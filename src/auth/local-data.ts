// DP Assistant — Données de l'application sur cet appareil (IndexedDB,
// pré-caches localStorage, club courant, caches API du Service Worker).
//
// purgeLocalData : déconnexion, changement d'utilisateur, suppression du
// compte, et bouton « Supprimer les données de cet appareil » (session
// expirée, club quitté, changement de compte Google).

import { errorMessage } from '../api/errors.ts';
import type { StoreName } from '../offline/types.ts';
import { offlineStore } from '../offline/offline-store.ts';
import { sealStartedDives } from '../offline/dive-vault.ts';
import { STORAGE_KEYS } from '../api/storage-keys.ts';
import { setCurrentClubId } from '../api/club-header.ts';

// Pré-caches et instantané du club (l'instantané de session LAST_USER est
// géré par auth-context : réécrit juste avant une purge de changement
// d'utilisateur, il n'est effacé que par wipeDeviceData / la déconnexion).
const LOCAL_KEYS = [STORAGE_KEYS.CACHE_DIVERS, STORAGE_KEYS.CACHE_SITES, STORAGE_KEYS.CLUB_SNAPSHOT];
const DATA_STORES: StoreName[] = ['outbox', 'dives', 'divers', 'sites', 'archives'];

/** Reste-t-il des données de l'application sur l'appareil ? */
export async function hasLocalData(store = offlineStore) {
  try {
    if (await store.get('meta', 'owner')) return true;
    for (const name of DATA_STORES) {
      if ((await store.allKeys(name)).length > 0) return true;
    }
  } catch {
    /* stockage indisponible : rien de lisible */
  }
  try {
    return [...LOCAL_KEYS, STORAGE_KEYS.LAST_USER].some((k) => localStorage.getItem(k) !== null);
  } catch {
    return false;
  }
}

/**
 * Efface toutes les données locales de l'application (outbox comprise), après
 * avoir scellé les fiches commencées non envoyées (dive-vault.ts). Si ce
 * scellement échoue, rien n'est effacé : une fiche ne se perd pas.
 * @returns false si les données n'ont pas pu être effacées
 */
export async function purgeLocalData({ store = offlineStore } = {}): Promise<boolean> {
  try {
    await sealStartedDives(store);
    await store.clearAll();
  } catch (err) {
    console.error('[auth] purge IndexedDB :', errorMessage(err));
    return false;
  }
  try {
    LOCAL_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* stockage indisponible : rien à purger */
  }
  setCurrentClubId(null);
  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.endsWith('-api')).map((n) => caches.delete(n)));
    }
  } catch {
    /* Cache API indisponible */
  }
  return true;
}

/**
 * « Supprimer les données de cet appareil » : tout ce que purgeLocalData
 * efface, plus l'instantané de session hors ligne. L'appelant recharge
 * ensuite la page (une session encore valide resynchronise le club courant
 * depuis le serveur).
 */
export async function wipeDeviceData({ store = offlineStore } = {}) {
  const purged = await purgeLocalData({ store });
  try {
    localStorage.removeItem(STORAGE_KEYS.LAST_USER);
  } catch {
    /* stockage indisponible */
  }
  return purged;
}
