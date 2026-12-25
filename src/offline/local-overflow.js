// DP Assistant — Débordement localStorage d'offline-store.js.
//
// Reçoit les écritures qu'IndexedDB refuse (Safari privé, connexion perdue,
// disque plein). Une ligne présente ici est plus récente que celle
// d'IndexedDB : offline-store la relit en priorité, puis la reverse.
// Une suppression refusée laisse une pierre tombale : la ligne ne doit pas
// réapparaître. Clés : dp-fb:{store}:{key}.

const PREFIX = 'dp-fb:';
const TOMBSTONE = { __dpDeleted: true };

const fullKey = (store, key) => `${PREFIX}${store}:${key}`;

export const isDeleted = (value) => value?.__dpDeleted === true;

function parse(raw) {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined; // entrée corrompue ignorée
  }
}

function rawOf(store, key) {
  try {
    return localStorage.getItem(fullKey(store, key));
  } catch {
    return null;
  }
}

/** Texte brut stocké : sert à ne retirer que la version qu'on a reversée. */
export { rawOf };

/** Valeur mise à l'abri, pierre tombale, ou undefined si absente. */
export function read(store, key) {
  return parse(rawOf(store, key));
}

export function write(store, key, value) {
  try {
    localStorage.setItem(fullKey(store, key), JSON.stringify(value));
  } catch (err) {
    // Quota dépassé : la donnée n'est écrite NULLE PART. L'appelant et l'écran
    // (dp:storageError) doivent le savoir.
    window.dispatchEvent(new CustomEvent('dp:storageError', { detail: { store, message: err.message } }));
    throw err;
  }
}

export const bury = (store, key) => write(store, key, TOMBSTONE);

export function drop(store, key) {
  try {
    localStorage.removeItem(fullKey(store, key));
  } catch {
    /* stockage indisponible */
  }
}

/** Retire l'entrée seulement si elle vaut encore `raw` (pas de version plus récente). */
export function dropIfSame(store, key, raw) {
  if (raw !== null && rawOf(store, key) === raw) drop(store, key);
}

export function keys(store) {
  const prefix = `${PREFIX}${store}:`;
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((k) => k?.startsWith(prefix))
      .map((k) => k.slice(prefix.length));
  } catch {
    return [];
  }
}

export function clear(store) {
  keys(store).forEach((key) => drop(store, key));
}
