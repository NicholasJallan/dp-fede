// DP Assistant — wrapper IndexedDB natif, zéro dépendance.
//
// Stores :
//   - outbox   : queue de mutations { id, kind, payload, attempts, lastError,
//                                     nextRetryAt, createdAt, status }
//   - divers   : snapshot local des plongeurs (avec flag _pending)
//   - sites    : snapshot local des sites
//   - archives : ancien store, vidé dans « dives » (archives-migration.ts)
//   - dives    : plongées, contenu complet
//   - meta     : curseurs de sync, propriétaire, coffre (dive-vault.ts)
//
// Aucune écriture ne doit disparaître : si IndexedDB refuse (Safari privé,
// connexion perdue à la mise en veille, disque plein), la connexion est
// rouverte une fois, puis la valeur part dans le débordement localStorage
// (local-overflow.ts). Les lectures fusionnent les deux, et le débordement est
// reversé dès qu'IndexedDB accepte de nouveau les écritures.
//
// DB_VERSION n'est pas à augmenter à la légère : une montée de version attend
// la fermeture des autres onglets (onblocked).

import type { StoreName, StoreRows } from './types.ts';
import { errorMessage } from '../api/errors.ts';
import * as overflow from './local-overflow.ts';
import { migrateArchivesToDives } from './archives-migration.ts';
import { VAULT_PREFIX } from './dive-safety.ts';

const DB_NAME = 'dp-offline';
const DB_VERSION = 2;
const STORES: readonly StoreName[] = ['outbox', 'divers', 'sites', 'archives', 'dives', 'meta'];
// Écritures poussées jusqu'au disque avant d'être confirmées : une tablette
// qui s'éteint batterie vide ne perd pas la dernière saisie.
const DURABLE_STORES: ReadonlySet<StoreName> = new Set<StoreName>(['outbox', 'dives']);

const requestResult = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function assertStore(name: StoreName) {
  if (!STORES.includes(name)) throw new Error(`Store inconnu : ${name}`);
}

function connect(onLost: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      STORES.filter((name) => !db.objectStoreNames.contains(name)).forEach((name) => db.createObjectStore(name));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = onLost;
      db.onversionchange = () => {
        db.close();
        onLost();
      };
      migrateArchivesToDives(db);
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('IDB open failed'));
    req.onblocked = () => reject(new Error('IDB open blocked'));
  });
}

/** Opération sur un object store IndexedDB. */
type StoreAction<T> = (store: IDBObjectStore) => IDBRequest<T>;
type WriteAction = (store: IDBObjectStore) => unknown;

async function writeTo(db: IDBDatabase, name: StoreName, action: WriteAction) {
  const options: IDBTransactionOptions | undefined = DURABLE_STORES.has(name) ? { durability: 'strict' } : undefined;
  const t = db.transaction(name, 'readwrite', options);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error || new Error('tx aborted'));
    t.onerror = () => reject(t.error || new Error('tx error'));
  });
  action(t.objectStore(name));
  await done;
}

const readFrom = <T>(db: IDBDatabase, name: StoreName, action: StoreAction<T>) =>
  requestResult(action(db.transaction(name, 'readonly').objectStore(name)));

// Une plongée mise à l'abri pendant qu'IndexedDB était illisible peut n'être
// que partielle : elle complète la ligne d'origine au lieu de la remplacer.
function combine(name: StoreName, base: unknown, spilled: unknown): unknown {
  return name === 'dives' && base ? { ...(base as object), ...(spilled as object) } : spilled;
}

// Fabrique : une instance par appel (état de connexion isolé). L'application
// utilise le singleton `offlineStore` ; les tests créent une instance neuve
// par cas. Les globaux (indexedDB, localStorage, window) sont lus à l'appel,
// jamais au chargement du module.
export function createOfflineStore() {
  let connection: Promise<IDBDatabase | null> | null = null;
  let localOnly = false; // tests : localStorage seul
  let writing = 0; // écritures en cours : aucun reversement pendant ce temps

  const forget = () => {
    connection = null;
  };

  function openDb(): Promise<IDBDatabase | null> {
    if (localOnly) return Promise.resolve(null);
    if (connection) return connection;
    const opening: Promise<IDBDatabase | null> = connect(forget).then<IDBDatabase | null, null>(
      async (db) => {
        await drainOverflow(db);
        return db;
      },
      (err) => {
        console.warn('[offline-store] IndexedDB indisponible → localStorage :', errorMessage(err));
        if (connection === opening) forget(); // nouvel essai à la prochaine opération
        return null;
      },
    );
    connection = opening;
    return opening;
  }

  // Exécute `run(db)` ; connexion morte : la rouvrir et réessayer une fois.
  // null (sans exécuter) si IndexedDB ne s'ouvre pas.
  async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<{ value: T } | null> {
    const db = await openDb();
    if (!db) return null;
    try {
      return { value: await run(db) };
    } catch (err) {
      console.warn('[offline-store] opération IndexedDB relancée :', errorMessage(err));
      forget();
      const fresh = await openDb();
      if (!fresh) throw err;
      return { value: await run(fresh) };
    }
  }

  // Reverse le débordement. Interrompu dès qu'une écriture commence : elle
  // serait sinon écrasée par une version plus ancienne.
  async function drainOverflow(db: IDBDatabase) {
    try {
      for (const name of STORES) {
        for (const key of overflow.keys(name)) {
          if (writing > 0) return;
          const raw = overflow.rawOf(name, key);
          const spilled = overflow.read(name, key);
          if (spilled === undefined) continue;
          const base = name === 'dives' ? await readFrom(db, name, (s) => s.get(key)) : null;
          if (writing > 0) return;
          await writeTo(db, name, (s) =>
            overflow.isDeleted(spilled) ? s.delete(key) : s.put(combine(name, base, spilled), key),
          );
          overflow.dropIfSame(name, key, raw);
        }
      }
    } catch (err) {
      console.warn('[offline-store] débordement conservé :', errorMessage(err));
    }
  }

  async function mutate(name: StoreName, key: string, action: WriteAction, spill: () => void) {
    assertStore(name);
    const raw = overflow.rawOf(name, key);
    writing += 1;
    let written = false;
    try {
      written = (await withDb((db) => writeTo(db, name, action))) !== null;
    } catch (err) {
      console.warn('[offline-store] écriture IndexedDB refusée → localStorage :', errorMessage(err));
    } finally {
      writing -= 1;
    }
    if (!written) {
      spill();
      return;
    }
    overflow.dropIfSame(name, key, raw);
    if (writing === 0 && STORES.some((n) => overflow.keys(n).length > 0)) {
      const db = await openDb();
      if (db) await drainOverflow(db);
    }
  }

  const put = (name: StoreName, key: string, value: unknown) =>
    mutate(
      name,
      key,
      (s) => s.put(value, key),
      () => overflow.write(name, key, value),
    );

  const del = (name: StoreName, key: string) =>
    mutate(
      name,
      key,
      (s) => s.delete(key),
      () => (localOnly || !window.indexedDB ? overflow.drop(name, key) : overflow.bury(name, key)),
    );

  async function get<S extends StoreName>(name: S, key: string): Promise<StoreRows[S] | null> {
    assertStore(name);
    const base = (await withDb((db) => readFrom(db, name, (s) => s.get(key))))?.value ?? null;
    const spilled = overflow.read(name, key);
    if (spilled === undefined) return base as StoreRows[S] | null;
    return overflow.isDeleted(spilled) ? null : (combine(name, base, spilled) as StoreRows[S]);
  }

  // Clés et valeurs d'un store, débordement compris.
  async function entries(name: StoreName) {
    assertStore(name);
    const stored = await withDb(async (db) => {
      const s = db.transaction(name, 'readonly').objectStore(name);
      const [ids, rows] = await Promise.all([requestResult(s.getAllKeys()), requestResult(s.getAll())]);
      return ids.map((id, i): [string, unknown] => [String(id), rows[i]]);
    });
    const merged = new Map<string, unknown>(stored?.value || []);
    for (const key of overflow.keys(name)) {
      const spilled = overflow.read(name, key);
      if (spilled === undefined) continue;
      if (overflow.isDeleted(spilled)) merged.delete(key);
      else merged.set(key, combine(name, merged.get(key), spilled));
    }
    return merged;
  }

  const all = async <S extends StoreName>(name: S) => [...(await entries(name)).values()] as StoreRows[S][];
  const allKeys = async (name: StoreName) => [...(await entries(name)).keys()];

  async function clear(name: StoreName) {
    assertStore(name);
    overflow.clear(name);
    await withDb((db) => writeTo(db, name, (s) => s.clear()));
  }

  // Vide tous les stores (déconnexion, changement d'utilisateur), sauf le
  // coffre des fiches commencées non envoyées (dive-vault.ts).
  async function clearAll() {
    for (const name of STORES.filter((n) => n !== 'meta')) await clear(name);
    for (const key of await allKeys('meta')) {
      if (!String(key).startsWith(VAULT_PREFIX)) await del('meta', key);
    }
  }

  return {
    get,
    put,
    del,
    all,
    allKeys,
    clear,
    clearAll,
    // Exposé pour les tests : localStorage seul.
    _useFallback: () => {
      localOnly = true;
    },
  };
}

export type LocalStore = ReturnType<typeof createOfflineStore>;

export const offlineStore = createOfflineStore();
