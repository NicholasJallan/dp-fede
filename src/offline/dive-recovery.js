// DP Assistant — Reprise au démarrage : lignes de plongée et file d'envoi
// remises d'accord (application fermée ou stockage en panne entre les deux
// écritures). À lancer avant toute saisie.

import { createPayload } from './dive-payload.js';

const withoutId = ({ client_uuid: _id, ...patch }) => patch;

/**
 * - Plongée jamais envoyée et absente de la file : création remise en file.
 * - Plongée connue du serveur, saisie locale non mise en file : renvoyée avec
 *   sa révision de base (le serveur signale un conflit s'il a mieux).
 * - Ligne d'une ancienne version, restée marquée « en attente » sans révision
 *   connue : marque retirée, le serveur fait foi.
 * @param {{ store: any, outbox: any }} deps
 * @returns {Promise<number>} nombre de plongées remises en file
 */
export async function recoverUnqueuedDives({ store, outbox }) {
  const queued = new Set((await outbox.pending()).map((it) => it.payload?.client_uuid));
  const orphans = (await store.all('dives')).filter(
    (row) => row._pending && row.client_uuid && !row.deleted && !queued.has(row.client_uuid),
  );
  let requeued = 0;
  for (const row of orphans) {
    const payload = createPayload(row, row.client_uuid);
    const known = row.synced || row.server_id;
    if (known && row.content_revision == null) {
      await store.put('dives', row.client_uuid, { ...row, _pending: false });
      continue;
    }
    if (!row.answers) continue;
    if (known) await outbox.enqueue('dive.update', { client_uuid: row.client_uuid, patch: withoutId(payload) });
    else await outbox.enqueue('dive.create', payload);
    requeued += 1;
  }
  return requeued;
}
