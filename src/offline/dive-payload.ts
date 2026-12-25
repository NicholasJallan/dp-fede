// DP Assistant — Contenu d'une plongée locale tel qu'envoyé au serveur.

import type { Dive } from '../domain/types.ts';

const CONTENT_FIELDS: readonly (keyof Dive)[] = ['answers', 'palanquees', 'render_state'];
const SENT_FIELDS: readonly (keyof Dive)[] = [
  ...CONTENT_FIELDS,
  'status',
  'date_plongee',
  'planned_at',
  'started_at',
  'site_nom',
  'dp_nom',
  'dp_qual',
  'activite',
];

const pick = (row: Partial<Dive>, fields: readonly (keyof Dive)[]): Partial<Dive> =>
  Object.fromEntries(fields.filter((f) => row?.[f] != null).map((f) => [f, row[f]]));

/** Saisie du DP seule (réponses, palanquées, suivi). */
export const contentOf = (row: Partial<Dive>) => pick(row, CONTENT_FIELDS);

/** Corps d'un POST /api/dives recréant la plongée depuis l'appareil. */
export const createPayload = (row: Partial<Dive>, client_uuid: string) => ({ ...pick(row, SENT_FIELDS), client_uuid });
