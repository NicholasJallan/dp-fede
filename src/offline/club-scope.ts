// DP Assistant — Périmètre « club » des données locales.
//
// Le store local (plongeurs, sites, plongées) ne contient que les données du
// club courant : meta['club'] mémorise ce club. Quand il change (switch,
// invitation acceptée, retrait, club modifié sur un autre appareil — détecté
// par GET /api/sync/state), les données de l'ancien club sont purgées avec
// leurs curseurs ?since= puis resynchronisées. On ne montre jamais les
// données d'un club dans un autre.
//
// L'outbox n'est PAS purgée : chaque item porte le club de sa mise en file
// (club_id) et repart vers ce club (en-tête X-DP-Club), cf. sync.ts. Les
// plongées en attente sont consignées et reviennent avec leur club (dive-vault.ts).

import type { OfflineStore, StoreName } from './types.ts';
import { STORAGE_KEYS } from '../api/storage-keys.ts';
import { setCurrentClubId } from '../api/club-header.ts';
import { parkPendingDives, unparkDives } from './dive-vault.ts';

export const CLUB_DATA_STORES: readonly StoreName[] = ['divers', 'sites', 'dives', 'archives'];
const META_CLUB = 'club';
const META_SYNC = 'sync';

/** Club auquel appartiennent les données locales (null si inconnu). */
export async function localClubId(store: OfflineStore): Promise<string | null> {
  return ((await store.get('meta', META_CLUB)) as string | null) || null;
}

/**
 * Vide les données de club de l'appareil (stores + curseurs + pré-caches)
 * et prévient les écrans (dp:dataChanged). L'outbox est conservée.
 */
export async function purgeClubData(store: OfflineStore) {
  for (const name of CLUB_DATA_STORES) await store.clear(name);
  await store.del('meta', META_SYNC);
  try {
    [STORAGE_KEYS.CACHE_DIVERS, STORAGE_KEYS.CACHE_SITES].forEach((k) => localStorage.removeItem(k));
  } catch {
    /* stockage indisponible : rien à purger */
  }
  for (const name of ['divers', 'sites', 'dives']) {
    window.dispatchEvent(new CustomEvent('dp:dataChanged', { detail: { store: name } }));
  }
}

// Ligne locale pas encore envoyée (création / modification en attente).
const isUnsent = (row: unknown) => {
  const { _pending, synced } = (row || {}) as { _pending?: boolean; synced?: boolean };
  return _pending === true || synced === false;
};

/**
 * Premier rattachement d'un appareil antérieur au socle club : ses données
 * locales viennent d'un espace inconnu (compte personnel ou structure
 * partagée de l'ancienne version). Les lignes déjà synchronisées sont
 * retirées (relues dans le bon club par le pull qui suit) ; celles pas encore
 * envoyées restent (leur écriture est dans l'outbox).
 */
export async function purgeSyncedClubData(store: OfflineStore) {
  for (const name of CLUB_DATA_STORES) {
    for (const key of await store.allKeys(name)) {
      if (!isUnsent(await store.get(name, key))) await store.del(name, key);
    }
  }
  await store.del('meta', META_SYNC);
  try {
    [STORAGE_KEYS.CACHE_DIVERS, STORAGE_KEYS.CACHE_SITES].forEach((k) => localStorage.removeItem(k));
  } catch {
    /* stockage indisponible : rien à purger */
  }
  for (const name of ['divers', 'sites', 'dives']) {
    window.dispatchEvent(new CustomEvent('dp:dataChanged', { detail: { store: name } }));
  }
}

/**
 * Rattache les données locales au club `clubId` (devient aussi le club
 * courant des prochaines écritures). Purge celles d'un autre club.
 * Premier rattachement (appareil antérieur au socle club) : seules les
 * lignes non encore envoyées sont gardées (cf. purgeSyncedClubData).
 * @returns true si le club a changé (purge effectuée)
 */
// Rattachements sérialisés : /api/auth/me et /api/sync/state peuvent
// répondre en même temps au démarrage ; deux purges concurrentes effaceraient
// les lignes que le pull vient d'écrire.
const queues = new WeakMap<OfflineStore, Promise<unknown>>();

export function bindLocalDataToClub(store: OfflineStore, clubId: string | null | undefined): Promise<boolean> {
  const run = (queues.get(store) || Promise.resolve()).then(() => bindNow(store, clubId));
  queues.set(
    store,
    run.catch(() => {}),
  );
  return run;
}

async function bindNow(store: OfflineStore, clubId: string | null | undefined) {
  if (!clubId) return false;
  // Les prochaines écritures (outbox) visent ce club.
  setCurrentClubId(clubId);
  const previous = await localClubId(store);
  if (previous === clubId) return false;
  if (previous) {
    await parkPendingDives(store, previous);
    await purgeClubData(store);
  } else await purgeSyncedClubData(store);
  await unparkDives(store, clubId);
  await store.put('meta', META_CLUB, clubId);
  if (previous) {
    window.dispatchEvent(new CustomEvent('dp:clubChanged', { detail: { from: previous, to: clubId } }));
  }
  return !!previous;
}

/**
 * Une écriture d'outbox concerne-t-elle les données affichées ? Un item mis
 * en file pour un autre club est envoyé à ce club, mais sa réponse ne doit
 * pas revenir dans le store local du club courant.
 */
export async function isInLocalScope(store: OfflineStore, itemClubId: string | null | undefined) {
  if (!itemClubId) return true;
  const local = await localClubId(store);
  return !local || local === itemClubId;
}
