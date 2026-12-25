// Palanquée en préparation : plafond de profondeur, DTR, rôles et âge.

import type { DiveRules } from '../../domain/rules-for.ts';
import type { Aptitude, Diver, PalMembre, Palanquee } from '../../domain/types.ts';
import { ageAt, dtrForProf, getMaxEnsLevel } from '../../domain/index.ts';

// Contexte d'aptitudes d'une palanquée : enseignant présent + mode (le bonus
// de formation n'existe qu'en enseignement).
export function palContextOf(rules: DiveRules, pal: Palanquee, membres = pal.membres) {
  return { maxEnsLevel: getMaxEnsLevel(membres), mode: rules.palMode({ ...pal, membres }) };
}

// Plafond effectif : aptitude la plus restrictive ∩ gaz ∩ limite DP ∩ site.
export function hardLimitFor(
  rules: DiveRules,
  pal: Palanquee,
  membres: PalMembre[],
  dp: Diver | null | undefined,
  siteMax = Infinity,
) {
  return rules.palHardLimit({
    membres,
    dp,
    sessionMax: Infinity,
    siteMax,
    melanges: pal.melanges || ['Air'],
    mode: rules.palMode({ ...pal, membres }),
    derogation: !!pal.derogation_formation_60,
  });
}

export const isEncadrantRole = (apt: Aptitude) => apt === 'GP' || /^E[1-4]$/.test(apt) || /^(ENS|GP)-/.test(apt || '');

export const ageOn = (birthIso: string | null | undefined, whenIso: string | undefined) =>
  ageAt(birthIso, whenIso ? new Date(whenIso) : new Date());

// DTR prévue suivant un éventuel changement de profondeur (prev → next).
export function withDtrFor(prev: Palanquee, next: Palanquee) {
  if (next.profMax === prev.profMax) return next;
  return { ...next, dtr: dtrForProf(next.dtr, prev.profMax, next.profMax) };
}

/** Palanquée d'une plongée à l'air, pas encore constituée (calcul du plafond). */
export const DRAFT_PAL: Palanquee = { id: '', membres: [], profMax: 0, duree: 0, melanges: ['Air'] };
