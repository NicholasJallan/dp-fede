// DP Assistant — Plongée commencée : règle unique, pure et testée.
//
// Dès la première mise à l'eau, la fiche de sécurité ne doit plus pouvoir
// disparaître (A322-72). Miroir serveur : backend/lib/DiveSafety.php.

import type { Dive, RenderState } from '../domain/types.ts';
import type { OfflineStore, OutboxItem } from './types.ts';

function parseState(value: RenderState | string | undefined): RenderState | null | undefined {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Au moins une palanquée est partie (statut, heure de départ ou suivi). */
export function hasStarted(dive: Partial<Dive> | null | undefined) {
  if (!dive) return false;
  if (dive.status === 'in_progress' || dive.status === 'archived' || dive.started_at) return true;
  return Object.keys(parseState(dive.render_state)?.heuresDebut || {}).length > 0;
}

const isDiveItem = (it: OutboxItem) => String(it?.kind).startsWith('dive.') && !!it.payload?.client_uuid;

/** Plongées commencées dont au moins une écriture n'est pas acquittée. */
export function startedDiveIds(items: OutboxItem[]): Set<string> {
  const started = items.filter(
    (it) => isDiveItem(it) && (hasStarted(it.payload as Partial<Dive>) || hasStarted(it.payload.patch)),
  );
  return new Set(started.flatMap((it) => it.payload.client_uuid ?? []));
}

/** L'action concerne-t-elle une des plongées `ids` ? */
export function concernsDive(item: OutboxItem, ids: ReadonlySet<string>) {
  return isDiveItem(item) && ids.has(item.payload.client_uuid || '');
}

/** Préfixe des entrées `meta` du coffre, épargnées par clearAll(). */
export const VAULT_PREFIX = 'vault:';

/**
 * Plongées commencées dont une écriture attend encore : d'après la file, ou
 * d'après la ligne locale quand l'écriture en attente ne porte que des réponses.
 * @returns client_uuid
 */
export async function unsentStartedIds(store: OfflineStore): Promise<Set<string>> {
  const items = await store.all('outbox');
  const rows = await store.all('dives');
  const startedRows = new Set(rows.filter(hasStarted).map((r) => r.client_uuid));
  const queued = items.filter(isDiveItem).flatMap((it) => it.payload.client_uuid ?? []);
  return new Set([...startedDiveIds(items), ...queued.filter((id) => startedRows.has(id))]);
}

/** Au-delà, une plongée en cours est une fiche oubliée : à terminer. */
const OVERDUE_MS = 12 * 3_600_000;

/** Fiche partie depuis plus de 12 h et toujours pas archivée. */
export function isOverdue(dive: Partial<Dive> | null | undefined, now = Date.now()) {
  const started = Date.parse(dive?.started_at || '');
  return dive?.status === 'in_progress' && now - started > OVERDUE_MS;
}
