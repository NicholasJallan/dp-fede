// DP Assistant — Wrapper offline-first par-dessus src/api/api.ts.
//
// decorateApiForOffline(api) remplace EN PLACE les méthodes write de `api`
// pour passer par l'outbox au lieu d'aller directement au réseau. Les
// méthodes read (list/get) sont aussi décorées avec un fallback offlineStore.
// La décoration est en place (et non une copie) : tous les modules importent
// le même objet `api`, décoré une seule fois au démarrage (src/app/bootstrap.ts).
//
// Cycle de vie des plongées :
//   dive.create  → POST   /api/dives  (status='prepared' par défaut)
//   dive.update  → PATCH  /api/dives/:id  (transitions + auto-save)
//   dive.delete  → DELETE /api/dives/:id  (suppression logique)
//   Drive        → hors outbox : finalizePendingDrive (src/screens/archive/finalize-pending-drive.ts)

import { errorMessage } from '../api/errors.ts';
import type { Api } from '../api/api.ts';
import type { DirectoryApi, DivesApi, OfflineDivesApi } from '../api/types.ts';
import type { Dive, Diver, Site } from '../domain/types.ts';
import type { LocalDive, OfflineStore, Outbox, OutboxItem, StoreName, StoreRows } from './types.ts';
import { offlineStore } from './offline-store.ts';
import { outbox as defaultOutbox } from './outbox.ts';
import { randomUUID } from './uuid.ts';
import { hasStarted, startedDiveIds } from './dive-safety.ts';
import { getCsrfToken } from '../api/google-drive.ts';
import { notifyIfAuthExpired } from '../api/auth-events.ts';
import { clubHeaders, getCurrentClubId } from '../api/club-header.ts';
import { REQUEST_TIMEOUT_MS, timeoutSignal } from '../api/fetch-timeout.ts';

interface OfflineContext {
  store: OfflineStore;
  outbox: Outbox;
  uuid: () => string;
}

/** Ligne de l'annuaire (plongeur ou site). */
interface DirectoryRows {
  divers: Diver;
  sites: Site;
}
type DirectoryStore = keyof DirectoryRows;

function emitDataChanged(store: StoreName) {
  window.dispatchEvent(new CustomEvent('dp:dataChanged', { detail: { store } }));
}

// Même tri que le serveur (ORDER BY nom, prenom) : une ligne locale insérée
// ne fait pas sauter la liste.
function byNom(a: { nom?: string; prenom?: string }, b: { nom?: string; prenom?: string }) {
  return (
    String(a.nom || '').localeCompare(String(b.nom || '')) ||
    String(a.prenom || '').localeCompare(String(b.prenom || ''))
  );
}

const rowKey = (row: { id: string }) => row?.id;

// Liste réconciliée (annuaire, sites) : la réponse serveur fait autorité, sauf
//   - les lignes `_pending` (créées / modifiées ici, pas encore poussées) :
//     fusionnées par-dessus, une création ne disparaît jamais au refresh ;
//   - les suppressions encore en file (`hiddenKeys`) : masquées ;
//   - les lignes confirmées absentes du serveur (supprimées ailleurs) :
//     purgées du store, sinon elles ressuscitent au passage hors ligne.
// Hors ligne : uniquement le store. (La liste sans ?since= exclut les
// soft-deletes : ce qui n'y est pas et n'est pas en attente n'existe plus.)
async function listWithFallback<S extends DirectoryStore>(
  store: OfflineStore,
  storeName: S,
  networkCall: () => Promise<DirectoryRows[S][]>,
  hiddenKeys: () => Promise<Set<string | undefined>>,
): Promise<DirectoryRows[S][]> {
  // Annuaire : le store porte les mêmes lignes que le serveur.
  const readLocal = async () => (await store.all(storeName)) as DirectoryRows[S][];
  // Lignes déjà synchronisées AVANT l'appel : seules elles peuvent être
  // purgées (une ligne poussée pendant l'appel n'est pas encore dans la
  // réponse et ne doit pas disparaître du store).
  const syncedBefore = new Set((await readLocal()).filter((r) => !r?._pending).map(rowKey));
  let list: DirectoryRows[S][];
  try {
    list = await networkCall();
  } catch {
    const hidden = await hiddenKeys();
    const cached = await readLocal();
    return cached.filter((r) => !r?.deleted && !hidden.has(rowKey(r))).sort(byNom);
  }
  if (!Array.isArray(list)) return list;

  const hidden = await hiddenKeys();
  const local = await readLocal();
  const pending = new Map<string, DirectoryRows[S]>();
  for (const row of local) {
    const key = rowKey(row);
    if (key && row._pending && !row.deleted) pending.set(key, row);
  }
  const seen = new Set<string>();
  for (const row of list) {
    const key = rowKey(row);
    if (!key) continue;
    seen.add(key);
    if (pending.has(key) || hidden.has(key)) continue; // nos écritures locales priment
    await store.put(storeName, key, row as StoreRows[S]);
  }
  for (const row of local) {
    const key = rowKey(row);
    if (key && !seen.has(key) && !pending.has(key) && syncedBefore.has(key)) await store.del(storeName, key);
  }
  const merged = list.filter((row) => !hidden.has(rowKey(row))).map((row) => pending.get(rowKey(row)) || row);
  for (const [key, row] of pending) if (!seen.has(key)) merged.push(row); // création pas encore poussée
  return merged.sort(byNom);
}

// ── Divers / Sites (même mécanique, kinds `diver.*` / `site.*`) ────────────

function decorateDirectory<S extends DirectoryStore>(
  resource: DirectoryApi<DirectoryRows[S]>,
  ctx: OfflineContext,
  storeName: S,
  kind: 'diver' | 'site',
) {
  type Row = DirectoryRows[S];
  const { store, outbox, uuid } = ctx;
  const originalList = resource.list;

  // Suppressions pas encore parties : la ligne reste masquée même si le
  // serveur la renvoie encore.
  const pendingDeletes = async () =>
    new Set(
      (await outbox.pending())
        .filter((it: OutboxItem) => it.kind === `${kind}.delete`)
        .map((it: OutboxItem) => it.payload?.id),
    );
  resource.list = async () => listWithFallback(store, storeName, () => originalList(), pendingDeletes);

  resource.create = async (data) => {
    const payload = { ...data, id: data.id || uuid() } as Row;
    await store.put(storeName, payload.id, { ...payload, _pending: true } as StoreRows[S]);
    await outbox.enqueue(`${kind}.create`, { ...payload });
    emitDataChanged(storeName);
    return { ...payload, _pending: true };
  };

  resource.update = async (id, data) => {
    const payload = { ...data, id } as Row;
    const cur = await store.get(storeName, id);
    await store.put(storeName, id, { ...(cur || {}), ...payload, _pending: true } as StoreRows[S]);
    await outbox.coalesce(
      `${kind}.update`,
      { ...payload },
      (it: OutboxItem) => it.payload.id === id,
      (prev, next) => ({ ...prev, ...next }),
    );
    emitDataChanged(storeName);
    return { ...payload, _pending: true };
  };

  resource.delete = async (id) => {
    await store.del(storeName, id);
    await outbox.enqueue(`${kind}.delete`, { id });
    emitDataChanged(storeName);
    return null;
  };
}

// ── Dives : lecture ─────────────────────────────────────────────────────

// Résumé de liste construit depuis une plongée locale non encore synchronisée.
function localDiveSummary(row: LocalDive): Dive {
  return {
    id: row.server_id || row.client_uuid || '',
    client_uuid: row.client_uuid,
    status: row.status || 'prepared',
    site_nom: row.site_nom,
    date_plongee: row.date_plongee,
    planned_at: row.planned_at,
    started_at: row.started_at,
    dp_nom: row.dp_nom,
    dp_qual: row.dp_qual,
    activite: row.activite,
    drive_link: row.drive_link || '',
    nb_palanquees: Array.isArray(row.palanquees) ? row.palanquees.length : 0,
    nb_plongeurs: Array.isArray(row.palanquees) ? row.palanquees.reduce((n, p) => n + (p.membres?.length || 0), 0) : 0,
    _pending: !!row._pending || !row.synced,
    synced: !!row.synced,
    drive_synced: !!row.drive_synced,
  };
}

// Persiste la liste serveur en local en conservant le contenu complet existant.
// Une ligne en attente d'envoi garde ses valeurs : le serveur est en retard sur
// elle (une plongée partie hors ligne y est encore « préparée »).
async function persistServerDives(store: OfflineStore, serverList: Dive[], local: LocalDive[]) {
  for (const row of serverList) {
    const key = row.client_uuid || row.id;
    const cur = local.find((l) => l.server_id === row.id || l.client_uuid === row.client_uuid);
    const merged = {
      ...(cur?._pending ? { ...row, ...cur } : { ...(cur || {}), ...row }),
      server_id: row.id,
      client_uuid: cur?.client_uuid || row.client_uuid,
      synced: true,
      drive_synced: !!row.drive_link,
    };
    if (key) await store.put('dives', key, merged);
  }
}

function mergeDiveLists(serverList: Dive[], local: LocalDive[]): Dive[] {
  const byKey = new Map<string, Dive>();
  for (const row of serverList) {
    const key = row.client_uuid || row.id;
    if (key)
      byKey.set(key, {
        ...row,
        _pending: false,
        drive_synced: !!row.drive_link,
        synced: true,
      });
  }
  for (const row of local) {
    const key = row.client_uuid || row.server_id || row.id || '';
    if (byKey.has(key) && !row._pending) continue;
    if (row.deleted) {
      byKey.delete(key);
      continue;
    }
    byKey.set(key, localDiveSummary(row));
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const da = a.date_plongee || '';
    const db = b.date_plongee || '';
    return db.localeCompare(da);
  });
}

/** Plongée locale rendue aux écrans : `id` peut manquer avant le premier envoi. */
const asDive = (row: LocalDive): Dive => row as Dive;

function decorateDiveReads(dives: OfflineDivesApi, ctx: OfflineContext, original: DivesApi) {
  const { store } = ctx;

  // list() : fusionne réseau + store local, déduplicé par client_uuid.
  dives.list = async () => {
    let serverList: Dive[] = [];
    let networkOk = false;
    try {
      serverList = await original.list();
      networkOk = true;
    } catch {
      /* offline */
    }

    const local = await store.all('dives');
    if (networkOk) await persistServerDives(store, serverList, local);
    return mergeDiveLists(serverList, local);
  };

  // listArchived() — utilisé par screen-archives.tsx et screen-home.tsx
  dives.listArchived = async () => {
    const all = await dives.list();
    return all.filter((d) => !d.status || d.status === 'archived');
  };

  // listActive() — plongées préparées + en cours (pour la home)
  dives.listActive = async () => {
    const all = await dives.list();
    return all.filter((d) => d.status === 'prepared' || d.status === 'in_progress');
  };

  // get(id) — préfère le store local si _pending (données plus récentes que le serveur).
  // Une lecture réseau réussie est persistée en local : la plongée préparée
  // en ligne reste complète si on la rouvre ensuite sans réseau.
  dives.get = async (id) => {
    const local = await store.get('dives', id);
    if (local?._pending) return asDive(local);
    try {
      const remote = await original.get(id);
      if (remote) {
        const key = remote.client_uuid || id;
        const cur = local || (await store.get('dives', key));
        if (!cur?._pending) {
          await store.put('dives', key, {
            ...(cur || {}),
            ...remote,
            client_uuid: key,
            server_id: remote.id,
            content_revision: remote.revision,
            synced: true,
            drive_synced: !!remote.drive_link,
          });
        }
      }
      return remote;
    } catch (err) {
      if (local) return asDive(local);
      const all = await store.all('dives');
      const hit = all.find((a) => a.server_id === id || a.client_uuid === id);
      if (hit) return asDive(hit);
      throw err;
    }
  };

  // getRemote(id) — lecture serveur stricte (aucun repli local) : sert à
  // confirmer qu'une transition (ex. archivage) a réellement été acceptée.
  dives.getRemote = (id) => original.get(id);

  // pendingDrive() — plongées archivées mais sans Drive
  dives.pendingDrive = async () => {
    const all = await store.all('dives');
    return all.filter((a): a is Dive => !!a.synced && !a.drive_synced && a.status === 'archived');
  };
}

// ── Dives : écriture ────────────────────────────────────────────────────

function decorateDiveWrites(dives: OfflineDivesApi, ctx: OfflineContext) {
  const { store, outbox, uuid } = ctx;

  // create(data) — optimistic + outbox
  dives.create = async (data) => {
    const client_uuid = data.client_uuid || uuid();
    const payload = { ...data, client_uuid };
    await store.put('dives', client_uuid, {
      ...payload,
      status: payload.status || 'prepared',
      _pending: true,
      synced: false,
      drive_synced: false,
    });
    await outbox.enqueue('dive.create', payload);
    emitDataChanged('dives');
    return { client_uuid, _pending: true };
  };

  // update(client_uuid, patch) — optimistic + outbox
  dives.update = async (client_uuid, patch) => {
    // Ligne locale illisible : enregistrer quand même ce qui vient d'être saisi.
    const cur: LocalDive =
      (await store.get('dives', client_uuid).catch((err: unknown) => {
        console.warn('[offline-api] lecture locale :', errorMessage(err));
        return null;
      })) || {};
    const merged: LocalDive = { ...cur, ...patch, client_uuid, _pending: true };
    if (patch.status === 'archived') {
      merged.drive_synced = !!patch.drive_link || !!cur.drive_link;
    }
    await store.put('dives', client_uuid, merged);
    await outbox.coalesce(
      'dive.update',
      { client_uuid, patch },
      (it: OutboxItem) => it.payload.client_uuid === client_uuid,
      (cur, next) => ({ client_uuid, patch: { ...cur.patch, ...next.patch } }),
    );
    emitDataChanged('dives');
    return merged;
  };

  // cancelArchive(client_uuid) — archivage refusé (« à revoir ») : le DP
  // revient à la plongée pour la corriger. Le statut 'archived' sort de la
  // file, sinon la première auto-sauvegarde (coalesce) le renverrait et
  // archiverait sans nouvelle confirmation. false : rien à annuler, ou envoi
  // en cours (l'issue appartient au serveur).
  dives.cancelArchive = async (client_uuid) => {
    const isArchiving = (it: OutboxItem) =>
      it.payload?.client_uuid === client_uuid &&
      ((it.kind === 'dive.update' && it.payload.patch?.status === 'archived') ||
        (it.kind === 'dive.create' && it.payload.status === 'archived'));
    const items = (await outbox.pending()).filter(isArchiving);
    if (items.length === 0 || items.some((it: OutboxItem) => it.status === 'inflight')) return false;

    for (const it of items) {
      if (it.kind === 'dive.create') {
        const { closed_at: _closed, ...payload } = it.payload;
        await outbox.update(it.id, {
          payload: { ...payload, status: 'in_progress' },
          status: 'pending',
          nextRetryAt: Date.now(),
        });
        continue;
      }
      const { status: _status, closed_at: _closed, ...patch } = it.payload.patch || {};
      if (Object.keys(patch).length === 0) await outbox.markDone(it.id);
      else
        await outbox.update(it.id, { payload: { ...it.payload, patch }, status: 'pending', nextRetryAt: Date.now() });
    }
    const cur = await store.get('dives', client_uuid);
    if (cur) {
      const { closed_at: _closed, ...rest } = cur;
      await store.put('dives', client_uuid, { ...rest, status: 'in_progress' });
    }
    window.dispatchEvent(new CustomEvent('dp:outboxChanged', { detail: { kind: 'dive.update', op: 'cancelArchive' } }));
    emitDataChanged('dives');
    return true;
  };

  // delete(client_uuid) — optimistic soft-delete. Jamais une plongée commencée
  // (le serveur refuse aussi : DIVE_STARTED).
  dives.delete = async (client_uuid) => {
    const cur = await store.get('dives', client_uuid);
    if (hasStarted(cur) || startedDiveIds(await outbox.pending()).has(client_uuid)) {
      throw new Error('Plongée commencée : la fiche de sécurité ne peut plus être supprimée.');
    }
    if (cur) await store.put('dives', client_uuid, { ...cur, deleted: true, _pending: true });
    await outbox.enqueue('dive.delete', { client_uuid });
    emitDataChanged('dives');
    return null;
  };

  // markDriveDone(client_uuid, drive_link) → PATCH server + store
  dives.markDriveDone = async (client_uuid, drive_link) => {
    const local = await store.get('dives', client_uuid);
    if (!local?.server_id) {
      throw new Error('Plongée non encore synchronisée — impossible de PATCH drive_link');
    }
    const res = await fetch(`/api/dives/${encodeURIComponent(local.server_id)}`, {
      method: 'PATCH',
      credentials: 'include',
      // Même club que les autres requêtes métier (cf. src/api/api.ts).
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': getCsrfToken(),
        ...clubHeaders(getCurrentClubId()),
      },
      body: JSON.stringify({ drive_link }),
      signal: timeoutSignal(REQUEST_TIMEOUT_MS),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      notifyIfAuthExpired(res.status, '/dives');
      throw new Error(json.error || `PATCH HTTP ${res.status}`);
    }
    await store.put('dives', client_uuid, { ...local, drive_link, drive_synced: true });
    emitDataChanged('dives');
    return json.data;
  };
}

/**
 * Décore `api` (divers, sites, dives) pour le mode offline-first.
 * `api` est modifié en place et renvoyé.
 */
export function decorateApiForOffline(api: Api, deps: Partial<OfflineContext> = {}): Api {
  const ctx: OfflineContext = {
    store: deps.store || offlineStore,
    outbox: deps.outbox || defaultOutbox,
    uuid: deps.uuid || randomUUID,
  };
  const originalDives = { ...api.dives };
  decorateDirectory(api.divers, ctx, 'divers', 'diver');
  decorateDirectory(api.sites, ctx, 'sites', 'site');
  decorateDiveReads(api.dives, ctx, originalDives);
  decorateDiveWrites(api.dives, ctx);
  return api;
}
