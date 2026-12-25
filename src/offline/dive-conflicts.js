// DP Assistant — Deux appareils ont modifié la même plongée.
//
// Le serveur refuse la seconde écriture (409 REVISION_CONFLICT) et la
// journalise ; l'appareil garde sa version et le DP choisit. Les deux choix
// lisent d'abord le serveur : sans réseau, ils échouent sans rien changer.

import { contentOf } from './dive-payload.js';

export const REVISION_CONFLICT = 'REVISION_CONFLICT';

const isConflict = (it) => it.status === 'review' && it.errorCode === REVISION_CONFLICT;

/** Plongées en attente d'un choix (client_uuid). */
export function conflictedDiveIds(items) {
  return [...new Set(items.filter(isConflict).map((it) => it.payload.client_uuid))];
}

async function readBoth(id, { store, outbox, api }) {
  const row = (await store.get('dives', id)) || { client_uuid: id };
  const remote = await api.dives.getRemote(row.server_id || id);
  const items = (await outbox.pending()).filter(
    (it) => it.kind === 'dive.update' && it.payload.client_uuid === id && it.status !== 'inflight',
  );
  return { row, remote, items };
}

const notifyDives = () => window.dispatchEvent(new CustomEvent('dp:dataChanged', { detail: { store: 'dives' } }));

/** Renvoie la version complète de cet appareil par-dessus celle du serveur. */
export async function keepLocalVersion(id, deps) {
  const { row, remote, items } = await readBoth(id, deps);
  await deps.store.put('dives', id, { ...row, content_revision: remote.revision, _pending: true });
  for (const it of items) {
    await deps.outbox.update(it.id, {
      payload: { client_uuid: id, patch: { ...contentOf(row), ...it.payload.patch } },
      status: 'pending',
      errorCode: null,
      lastError: null,
      nextRetryAt: Date.now(),
    });
  }
  window.dispatchEvent(new CustomEvent('dp:outboxChanged', { detail: { kind: 'dive.update', op: 'keepLocal' } }));
}

/** Adopte la version du serveur ; celle de l'appareil reste dans son journal. */
export async function takeServerVersion(id, deps) {
  const { row, remote, items } = await readBoth(id, deps);
  await deps.store.put('dives', id, {
    ...row,
    ...remote,
    client_uuid: id,
    server_id: remote.id,
    content_revision: remote.revision,
    synced: true,
    drive_synced: !!remote.drive_link,
    _pending: false,
  });
  for (const it of items) await deps.outbox.markDone(it.id);
  window.dispatchEvent(new CustomEvent('dp:diveReplaced', { detail: { client_uuid: id } }));
  notifyDives();
}
