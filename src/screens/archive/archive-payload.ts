// Contenu archivé d'une plongée et nom des fichiers déposés.

import type { Abandons, Answers, Dive, Diver, Palanquee, Realise } from '../../domain/types.ts';

// Noms de fichiers : date-heure en tête pour un tri naturel dans Drive.
export function buildFilename(answers: Answers, type: string, siteNom?: string | null) {
  const dt = answers.date || '';
  const time = dt.length >= 16 ? dt.slice(11, 16).replace(':', 'h') : '';
  const site = (siteNom || answers.site_nom || answers.site || 'site').replace(/[^a-zA-Z0-9]/g, '-').slice(0, 30);
  return `${dt.slice(0, 10)}${time ? `-${time}` : ''}-${type}-${site}.pdf`;
}

// Palanquées enrichies des noms et licences (l'archive reste lisible même si
// l'annuaire change ensuite).
function enrichPalanquees(palanquees: Palanquee[], divers: Diver[]) {
  const byId = Object.fromEntries(divers.map((d) => [d.id, d]));
  return palanquees.map((p) => ({
    ...p,
    membres: (p.membres || []).map((m) => {
      const d: Partial<Diver> = byId[m.diverId || ''] || {};
      return { ...m, nom: d.nom || m.nom || '?', prenom: d.prenom || m.prenom || '', licence: d.licence || '' };
    }),
  }));
}

export interface ScreenArchiveProps {
  answers: Answers;
  palanquees: Palanquee[];
  divers: Diver[];
  pressions: Record<string, string>;
  realises: Record<string, Realise>;
  heuresDebut: Record<string, string>;
  departs: Record<string, number>;
  heuresFin: Record<string, string>;
  abandons: Abandons;
  checked: Record<string, boolean>;
  comments: Record<string, string>;
  diveId: string | null;
  onStartNew: () => void;
  onArchiveDone?: () => void;
  /** Archivage refusé : retour à la fiche ; false si l'envoi est déjà parti. */
  onBackToDive: () => Promise<boolean>;
}

export function archivePayload(props: ScreenArchiveProps): Partial<Dive> {
  const {
    answers,
    palanquees,
    divers,
    pressions,
    realises,
    heuresDebut,
    departs,
    heuresFin,
    abandons,
    checked,
    comments,
  } = props;
  return {
    status: 'archived',
    closed_at: new Date().toISOString(),
    site_nom: answers.site_nom || answers.site || '',
    dp_nom: answers.dp_nom || '',
    dp_qual: answers.dp_qual || '',
    activite: answers.activite || '',
    date_plongee: answers.date || '',
    answers,
    palanquees: enrichPalanquees(palanquees, divers),
    render_state: { pressions, realises, heuresDebut, departs, heuresFin, abandons, checked, comments },
  };
}
