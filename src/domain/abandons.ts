// DP Assistant — Plongeurs qui n'ont pas plongé : restés à bord, ou revenus
// aussitôt après le départ de leur palanquée. Ils restent inscrits sur la fiche
// (paramètres prévus et réalisés, A322-72) avec l'heure et le motif, mais ne
// comptent ni dans les règles, ni dans les statistiques, ni dans le quota du jour.
//
// Une palanquée n'a pas plongé quand aucun de ses membres n'a plongé.
// Portage PHP : backend/lib/Abandons.php ; cas communs : tests/fixtures/abandons.json.

import type { Abandon, Abandons, Palanquee, PalMembre } from './types.ts';

export const MOTIF_MAX = 200;

type PalLike = Pick<Partial<Palanquee>, 'id' | 'membres'>;

/** Clé d'un membre dans le suivi (abandons, pressions de sortie). */
export const memberKey = (pal: PalLike, m: Partial<PalMembre>) => `${pal.id}-${m.diverId || m.id || ''}`;

export function abandonOf(pal: PalLike, m: Partial<PalMembre>, abandons: Abandons | undefined): Abandon | undefined {
  return abandons?.[memberKey(pal, m)];
}

/** Membres ayant plongé (ou devant encore plonger). */
export function activeMembers(pal: PalLike, abandons: Abandons | undefined): PalMembre[] {
  return (pal.membres || []).filter((m) => !abandonOf(pal, m, abandons));
}

export function isPalAbandoned(pal: PalLike, abandons: Abandons | undefined) {
  return (pal.membres || []).length > 0 && activeMembers(pal, abandons).length === 0;
}

/** Heure du dernier renoncement d'une palanquée qui n'a pas plongé. */
export function palAbandonHeure(pal: PalLike, abandons: Abandons | undefined): string | undefined {
  if (!isPalAbandoned(pal, abandons)) return undefined;
  return (pal.membres || [])
    .map((m) => abandonOf(pal, m, abandons)?.heure || '')
    .sort()
    .at(-1);
}

/** Composition réelle : c'est elle que les règles contrôlent. */
export function withoutAbandons<P extends PalLike>(palanquees: P[], abandons: Abandons | undefined): P[] {
  return palanquees.map((p) => ({ ...p, membres: activeMembers(p, abandons) }));
}

export function formatAbandon({ heure, motif }: Abandon) {
  const why = (motif || '').trim();
  return `N'a pas plongé (${heure})${why ? ` : ${why}` : ''}`;
}

/**
 * Renoncements après la saisie du DP pour une palanquée : les nouveaux prennent
 * l'heure et le motif donnés, ceux déjà notés gardent les leurs, les décochés
 * disparaissent.
 */
export function applyAbandons(
  abandons: Abandons,
  pal: PalLike,
  selected: ReadonlySet<string>,
  { heure, motif = '' }: Abandon,
): Abandons {
  const keys = (pal.membres || []).map((m) => memberKey(pal, m));
  const others = Object.entries(abandons).filter(([key]) => !keys.includes(key));
  const noted = { heure, motif: motif.trim().slice(0, MOTIF_MAX) };
  const mine = keys.filter((key) => selected.has(key)).map((key) => [key, abandons[key] ?? noted]);
  return Object.fromEntries([...others, ...mine]);
}
