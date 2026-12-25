// DP Assistant — Envoi des plongées de l'outbox (dive.create / update / delete).
//
// Chaque PATCH porte la dernière révision du contenu lue par cet appareil
// (`base_revision`) et son identifiant : le serveur refuse (409
// REVISION_CONFLICT) d'écraser ce qu'un autre appareil a écrit entre-temps.
// `content_revision` n'avance donc que sur un accusé de réception ou une
// lecture du contenu complet, jamais sur une liste (résumé).

import { asApiError } from '../api/errors.ts';
import type { DiveAck } from '../api/types.ts';
import type { DiveItem, HttpSend, LocalDive, OfflineStore, Outbox, OutboxItem, SyncCursors } from './types.ts';
import type { Dive } from '../domain/types.ts';
import { hasStarted, unsentStartedIds, concernsDive } from './dive-safety.ts';
import { createPayload } from './dive-payload.ts';
import { findDiveRow } from './dive-vault.ts';
import { getDeviceId } from './device-id.ts';
import { REVISION_CONFLICT } from './dive-conflicts.ts';

const emit = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

interface DiveHandlerDeps {
  store: OfflineStore;
  outbox: Outbox;
  http: HttpSend;
  /** L'item appartient-il au club dont les données sont affichées ? */
  inScope: (item: OutboxItem) => Promise<boolean>;
}

export function createDiveHandlers({ store, outbox, http, inScope }: DiveHandlerDeps) {
  /** Autres écritures de la même plongée encore en file. */
  async function othersQueued(item: DiveItem) {
    const ids = new Set([item.payload.client_uuid]);
    return (await outbox.pending()).filter((it) => it.id !== item.id && concernsDive(it, ids));
  }

  // Accusé de réception : la fiche reste « en attente » tant qu'une saisie
  // plus récente est en file (sinon le pull écraserait ce qui n'est pas parti).
  async function acknowledge(item: DiveItem, written: Partial<Dive>, res: DiveAck | null) {
    if (!(await inScope(item))) return;
    const { client_uuid } = item.payload;
    const local: LocalDive = (await store.get('dives', client_uuid)) || {};
    const stillQueued = (await othersQueued(item)).length > 0;
    await store.put('dives', client_uuid, {
      // La saisie locale postérieure à l'envoi l'emporte sur ce qui a été envoyé.
      ...(stillQueued ? { ...written, ...local } : { ...local, ...written }),
      client_uuid,
      server_id: res?.id || local.server_id,
      content_revision: res?.revision ?? local.content_revision,
      synced: true,
      _pending: stillQueued,
    });
  }

  // 409 EMPTY_OVERWRITE_REFUSED = patch qui aurait vidé la plongée : le
  // prochain pull rapatrie la vraie version (l'item part en revue).
  async function acceptServerVersion(client_uuid: string) {
    const cur = await store.get('dives', client_uuid);
    if (cur) await store.put('dives', client_uuid, { ...cur, _pending: false });
    const meta = ((await store.get('meta', 'sync')) || {}) as SyncCursors;
    await store.put('meta', 'sync', { ...meta, dives: null });
  }

  // Fiche commencée que le serveur ne connaît pas (ou plus) : la recréer
  // depuis l'appareil plutôt que de l'abandonner.
  async function recreate(item: DiveItem, row: LocalDive | null, refusal: unknown): Promise<DiveAck> {
    const content: LocalDive = { ...(row || {}), ...item.payload.patch };
    const started = (await unsentStartedIds(store)).has(item.payload.client_uuid) || hasStarted(content);
    if (!started || !content.answers) throw refusal;
    const body = { ...createPayload(content, item.payload.client_uuid), device_id: getDeviceId() };
    const res = await http<DiveAck>('POST', '/api/dives', body, item.club_id);
    if (res?.duplicate) throw refusal;
    return res;
  }

  return {
    'dive.create': async (item: DiveItem) => {
      const res = await http<DiveAck>(
        'POST',
        '/api/dives',
        { ...item.payload, device_id: getDeviceId() },
        item.club_id,
      );
      await acknowledge(item, item.payload as Partial<Dive>, res);
      emit('dp:diveSynced', { client_uuid: item.payload.client_uuid, server_id: res.id });
    },

    'dive.update': async (item: DiveItem) => {
      const { client_uuid, patch } = item.payload;
      const row = await findDiveRow(store, item.club_id, client_uuid);
      if (row && !row.server_id && (await othersQueued(item)).some((it) => it.kind === 'dive.create')) {
        throw new Error(`dive.update: server_id inconnu pour ${client_uuid} — create pas encore synced`);
      }
      // Le serveur accepte aussi le client_uuid comme identifiant.
      const target = row?.server_id || client_uuid;
      const body = { ...patch, base_revision: row?.content_revision, device_id: getDeviceId() };
      let res: DiveAck;
      try {
        res = await http<DiveAck>('PATCH', `/api/dives/${encodeURIComponent(target)}`, body, item.club_id);
      } catch (err) {
        if (asApiError(err).status === 409 && asApiError(err).code !== REVISION_CONFLICT)
          await acceptServerVersion(client_uuid);
        if (asApiError(err).status !== 404) throw err;
        res = await recreate(item, row, err);
      }
      await acknowledge(item, patch || {}, res);
      emit('dp:dataChanged', { store: 'dives' });
    },

    'dive.delete': async (item: DiveItem) => {
      const { client_uuid } = item.payload;
      const local = await store.get('dives', client_uuid);
      // Jamais synchronisée (pas de server_id) : rien à supprimer côté serveur.
      const target = local ? local.server_id : client_uuid;
      if (target) {
        await http('DELETE', `/api/dives/${encodeURIComponent(target)}`, {}, item.club_id);
      }
      await store.del('dives', client_uuid);
      emit('dp:dataChanged', { store: 'dives' });
    },
  };
}
