// DP Assistant — Plongée commencée : règle unique, pure et testée.
//
// Dès la première mise à l'eau, la fiche de sécurité ne doit plus pouvoir
// disparaître (A322-72). Miroir serveur : backend/lib/DiveSafety.php.

function parseState(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Au moins une palanquée est partie (statut, heure de départ ou suivi). */
export function hasStarted(dive) {
  if (!dive) return false;
  if (dive.status === 'in_progress' || dive.status === 'archived' || dive.started_at) return true;
  return Object.keys(parseState(dive.render_state)?.heuresDebut || {}).length > 0;
}

const isDiveItem = (it) => String(it?.kind).startsWith('dive.') && !!it.payload?.client_uuid;

/** Plongées commencées dont au moins une écriture n'est pas acquittée. */
export function startedDiveIds(items) {
  const started = items.filter((it) => isDiveItem(it) && (hasStarted(it.payload) || hasStarted(it.payload.patch)));
  return new Set(started.map((it) => it.payload.client_uuid));
}

/** L'action concerne-t-elle une des plongées `ids` ? */
export function concernsDive(item, ids) {
  return isDiveItem(item) && ids.has(item.payload.client_uuid);
}

/** Préfixe des entrées `meta` du coffre, épargnées par clearAll(). */
export const VAULT_PREFIX = 'vault:';

/**
 * Plongées commencées dont une écriture attend encore : d'après la file, ou
 * d'après la ligne locale quand l'écriture en attente ne porte que des réponses.
 * @returns {Promise<Set<string>>} client_uuid
 */
export async function unsentStartedIds(store) {
  const items = await store.all('outbox');
  const rows = await store.all('dives');
  const startedRows = new Set(rows.filter(hasStarted).map((r) => r.client_uuid));
  const queued = items.filter(isDiveItem).map((it) => it.payload.client_uuid);
  return new Set([...startedDiveIds(items), ...queued.filter((id) => startedRows.has(id))]);
}

/** Au-delà, une plongée en cours est une fiche oubliée : à terminer. */
const OVERDUE_MS = 12 * 3_600_000;

/** Fiche partie depuis plus de 12 h et toujours pas archivée. */
export function isOverdue(dive, now = Date.now()) {
  const started = Date.parse(dive?.started_at || '');
  return dive?.status === 'in_progress' && now - started > OVERDUE_MS;
}
