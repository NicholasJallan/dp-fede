// DP Assistant — Débordement localStorage d'offline-store.ts.
//
// Reçoit les écritures qu'IndexedDB refuse (Safari privé, connexion perdue,
// disque plein). Une ligne présente ici est plus récente que celle
// d'IndexedDB : offline-store la relit en priorité, puis la reverse.
// Une suppression refusée laisse une pierre tombale : la ligne ne doit pas
// réapparaître. Clés : dp-fb:{store}:{key}.

import { errorMessage } from '../api/errors.ts';
import type { StoreName } from './types.ts';

const PREFIX = 'dp-fb:';
const TOMBSTONE = { __dpDeleted: true };

const fullKey = (store: StoreName, key: string) => `${PREFIX}${store}:${key}`;

export const isDeleted = (value: unknown) =>
  typeof value === 'object' && value !== null && '__dpDeleted' in value && value.__dpDeleted === true;

function parse(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined; // entrée corrompue ignorée
  }
}

function rawOf(store: StoreName, key: string) {
  try {
    return localStorage.getItem(fullKey(store, key));
  } catch {
    return null;
  }
}

/** Texte brut stocké : sert à ne retirer que la version qu'on a reversée. */
export { rawOf };

/** Valeur mise à l'abri, pierre tombale, ou undefined si absente. */
export function read(store: StoreName, key: string) {
  return parse(rawOf(store, key));
}

export function write(store: StoreName, key: string, value: unknown) {
  try {
    localStorage.setItem(fullKey(store, key), JSON.stringify(value));
  } catch (err) {
    // Quota dépassé : la donnée n'est écrite NULLE PART. L'appelant et l'écran
    // (dp:storageError) doivent le savoir.
    window.dispatchEvent(new CustomEvent('dp:storageError', { detail: { store, message: errorMessage(err) } }));
    throw err;
  }
}

export const bury = (store: StoreName, key: string) => write(store, key, TOMBSTONE);

export function drop(store: StoreName, key: string) {
  try {
    localStorage.removeItem(fullKey(store, key));
  } catch {
    /* stockage indisponible */
  }
}

/** Retire l'entrée seulement si elle vaut encore `raw` (pas de version plus récente). */
export function dropIfSame(store: StoreName, key: string, raw: string | null) {
  if (raw !== null && rawOf(store, key) === raw) drop(store, key);
}

export function keys(store: StoreName) {
  const prefix = `${PREFIX}${store}:`;
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((k) => k !== null && k.startsWith(prefix))
      .map((k) => (k || '').slice(prefix.length));
  } catch {
    return [];
  }
}

export function clear(store: StoreName) {
  keys(store).forEach((key) => drop(store, key));
}
