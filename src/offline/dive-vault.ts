// DP Assistant — Mise à l'abri des plongées non envoyées quand les données
// locales sont purgées.
//
// Coffre (vault:…) : à la déconnexion, au changement de compte ou à la
// suppression des données de l'appareil, les fiches COMMENCÉES dont le serveur
// n'a pas accusé réception y sont scellées avec leurs actions en attente. Il
// n'est montré à personne et n'est rendu qu'au même compte, à sa reconnexion.
//
// Consigne (parked:…) : au changement de club, les lignes en attente de
// l'ancien club y restent (leurs actions sont toujours dans l'outbox) et
// reviennent avec ce club.

import type { LocalDive, OfflineStore, OutboxItem, VaultEntry } from './types.ts';
import { VAULT_PREFIX, concernsDive, unsentStartedIds } from './dive-safety.ts';

const PARKED_PREFIX = 'parked:';
const parkedKey = (clubId: string | null, id: string) => `${PARKED_PREFIX}${clubId}:${id}`;

const metaKeys = async (store: OfflineStore, prefix: string) =>
  (await store.allKeys('meta')).filter((k) => String(k).startsWith(prefix));

/** Ligne locale d'une plongée, y compris consignée pour un autre club. */
export async function findDiveRow(store: OfflineStore, clubId: string | null, id: string): Promise<LocalDive | null> {
  return (await store.get('dives', id)) || ((await store.get('meta', parkedKey(clubId, id))) as LocalDive | null);
}

/** Avant de vider les plongées du club `clubId` : consigner celles en attente. */
export async function parkPendingDives(store: OfflineStore, clubId: string | null) {
  for (const row of await store.all('dives')) {
    if (row._pending && row.client_uuid) await store.put('meta', parkedKey(clubId, row.client_uuid), row);
  }
}

/** Retour dans le club `clubId` : rendre les lignes dont l'envoi attend toujours. */
export async function unparkDives(store: OfflineStore, clubId: string | null) {
  const items = await store.all('outbox');
  for (const key of await metaKeys(store, `${PARKED_PREFIX}${clubId}:`)) {
    const row = (await store.get('meta', key)) as LocalDive | null;
    const id = row?.client_uuid;
    if (id && items.some((it) => concernsDive(it, new Set([id])))) {
      await store.put('dives', id, row);
    }
    await store.del('meta', key);
  }
}

/**
 * Scelle les fiches commencées non envoyées. À appeler AVANT toute purge ; une
 * exception signifie que rien ne doit être effacé.
 * @returns nombre de fiches scellées
 */
export async function sealStartedDives(store: OfflineStore): Promise<number> {
  const owner = (await store.get('meta', 'owner')) as VaultEntry['owner'];
  const items = await store.all('outbox');
  const ids = await unsentStartedIds(store);
  for (const id of ids) {
    const key = `${VAULT_PREFIX}${owner}:${id}`;
    const previous = (await store.get('meta', key)) as VaultEntry | null;
    const own = items.filter((it) => concernsDive(it, new Set([id])));
    const kept = (previous?.items || []).filter((it) => !own.some((o) => o.id === it.id));
    const dive = (await findDiveRow(store, own[0]?.club_id ?? null, id)) || previous?.dive || null;
    const entry: VaultEntry = { owner, dive, items: [...kept, ...own], sealedAt: Date.now() };
    await store.put('meta', key, entry);
  }
  return ids.size;
}

/** Fiches scellées sur cet appareil, tous comptes confondus (écran de connexion). */
export async function countVaultedDives(store: OfflineStore) {
  return (await metaKeys(store, VAULT_PREFIX)).length;
}

async function restoreEntry(store: OfflineStore, { dive, items }: { dive: LocalDive | null; items: OutboxItem[] }) {
  const localClub = await store.get('meta', 'club');
  if (dive?.client_uuid) {
    const clubId = items[0]?.club_id;
    const row = { ...dive, _pending: true };
    if (!clubId || !localClub || clubId === localClub) await store.put('dives', dive.client_uuid, row);
    else await store.put('meta', parkedKey(clubId, dive.client_uuid), row);
  }
  for (const it of items) {
    const status = it.status === 'inflight' ? 'pending' : it.status;
    await store.put('outbox', it.id, { ...it, status, nextRetryAt: Date.now() });
  }
}

/**
 * Rend au compte `owner` ses fiches scellées, actions en attente comprises.
 * L'entrée n'est retirée du coffre qu'une fois tout réécrit.
 * @returns nombre de fiches rendues
 */
export async function restoreVault(store: OfflineStore, owner: VaultEntry['owner']): Promise<number> {
  let restored = 0;
  for (const key of await metaKeys(store, VAULT_PREFIX)) {
    const entry = (await store.get('meta', key)) as VaultEntry | null;
    // Sans propriétaire connu (ancien appareil) : au premier compte connecté,
    // comme le reste des données locales.
    if (!entry || (entry.owner != null && entry.owner !== owner)) continue;
    await restoreEntry(store, entry);
    await store.del('meta', key);
    restored += 1;
  }
  if (restored > 0) window.dispatchEvent(new CustomEvent('dp:outboxChanged', { detail: { op: 'restore' } }));
  return restored;
}
