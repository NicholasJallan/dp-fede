// DP Assistant — Contenu d'une plongée locale tel qu'envoyé au serveur.

const CONTENT_FIELDS = ['answers', 'palanquees', 'render_state'];
const SENT_FIELDS = [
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

const pick = (row, fields) => Object.fromEntries(fields.filter((f) => row?.[f] != null).map((f) => [f, row[f]]));

/** Saisie du DP seule (réponses, palanquées, suivi). */
export const contentOf = (row) => pick(row, CONTENT_FIELDS);

/** Corps d'un POST /api/dives recréant la plongée depuis l'appareil. */
export const createPayload = (row, client_uuid) => ({ ...pick(row, SENT_FIELDS), client_uuid });
