// DP Assistant — Règles applicables selon la juridiction de la plongée.
//
// Les écrans et la validation passent par rulesFor(juridiction) plutôt que
// d'importer directement un domaine. Chaque profil expose `validatePal` et
// une API commune à l'interface des palanquées (rôles proposés, plafonds,
// DP, mélanges). Portage PHP de la validation : backend/lib/RulesFor.php.

import type {
  Answers,
  ChecklistPhase,
  Diver,
  DiversById,
  Issue,
  Jurisdiction,
  MelangeOption,
  PalContext,
  PalMode,
  PalType,
} from './types.ts';
import type { DpInput, PalInput } from './pal-helpers.ts';
import { aptitudeMaxDepth, getAvailableMelanges, getDiverAptitudes, getDpMaxDepth, getPalType } from './aptitudes.ts';
import { CHECKLIST_RULES } from './checklist.ts';
import { computePalHardLimit } from './depth-clamp.ts';
import { normalizeJurisdiction } from './jurisdiction.ts';
import { derivePalMode, ENS_LEVELS, validatePal } from './pal-rules.ts';
import {
  pfAvailableMelanges,
  pfDpMaxDepth,
  pfIsDpCandidate,
  pfIsEnseignantRole,
  pfPalHardLimit,
  pfPalMode,
  pfPalType,
  pfRolesFor,
} from './pf/pf-ui.ts';
import { PF_CHECKLIST_RULES } from './pf/pf-checklist.ts';
import { validatePalPf } from './pf/pf-rules.ts';

const FR_DP_LEVELS = ['E1', 'E2', 'E3', 'E4', 'N5'];

/** Règles d'une juridiction, telles que les écrans les utilisent. */
export interface DiveRules {
  jurisdiction: Jurisdiction;
  validatePal: (pal: PalInput, diversById: DiversById, answers: Answers, dp: DpInput) => Issue[];
  checklistRules: ChecklistPhase[];
  rolesFor: (diver: Partial<Diver> | null | undefined, palContext?: PalContext) => string[];
  palHardLimit: (args: HardLimitArgs) => number;
  dpMaxDepth: (mode: PalMode | null | undefined, dp: DpInput, melanges?: string[]) => number;
  palMode: (pal: PalInput | null | undefined) => PalMode;
  palType: (membres: { aptitude?: string; _bapteme?: boolean }[] | undefined, mode?: PalMode | null) => PalType;
  availableMelanges: (dp: DpInput) => MelangeOption[];
  isDpCandidate: (diver: Partial<Diver> | null | undefined) => boolean;
  isEnseignantRole: (role: string) => boolean;
}

/** Bornes d'une palanquée : membres, DP, gaz, session et site. */
export interface HardLimitArgs {
  membres: { aptitude?: string }[] | undefined;
  dp: DpInput;
  melanges?: string[];
  mode?: PalMode | null;
  derogation?: boolean;
  sessionMax?: number;
  siteMax?: number;
}

/** Accès directs au Code du sport, propres au profil FR. */
interface FrAccess {
  getDiverAptitudes: typeof getDiverAptitudes;
  getDpMaxDepth: typeof getDpMaxDepth;
  computePalHardLimit: typeof computePalHardLimit;
}

const FR_RULES: DiveRules & FrAccess = Object.freeze({
  jurisdiction: 'FR',
  validatePal,
  checklistRules: CHECKLIST_RULES,
  // Accès historiques (code du sport).
  getDiverAptitudes,
  getDpMaxDepth,
  computePalHardLimit,
  // API commune.
  rolesFor: (diver: Partial<Diver> | null | undefined, palContext?: PalContext) =>
    getDiverAptitudes(diver, false, palContext),
  palHardLimit: (args: HardLimitArgs) => computePalHardLimit({ ...args, aptitudeMaxDepth, getPalType, getDpMaxDepth }),
  dpMaxDepth: (mode: PalMode | null | undefined, dp: Partial<Diver> | null | undefined) =>
    getDpMaxDepth(mode === 'enseignement' ? 'formation' : 'exploration', dp),
  palMode: derivePalMode,
  palType: getPalType,
  availableMelanges: getAvailableMelanges,
  isDpCandidate: (diver: Partial<Diver> | null | undefined) => FR_DP_LEVELS.includes(diver?.niveau_encadrant || ''),
  isEnseignantRole: (role: string) => ENS_LEVELS.includes(role),
});

const PF_RULES: DiveRules = Object.freeze({
  jurisdiction: 'PF',
  validatePal: validatePalPf,
  checklistRules: PF_CHECKLIST_RULES,
  rolesFor: (diver: Partial<Diver> | null | undefined) => pfRolesFor(diver),
  palHardLimit: pfPalHardLimit,
  dpMaxDepth: pfDpMaxDepth,
  palMode: pfPalMode,
  palType: pfPalType,
  availableMelanges: pfAvailableMelanges,
  isDpCandidate: pfIsDpCandidate,
  isEnseignantRole: pfIsEnseignantRole,
});

/** @param jurisdiction 'FR' | 'PF' (toute autre valeur → FR) */
export function rulesFor(jurisdiction: unknown): DiveRules {
  return normalizeJurisdiction(jurisdiction) === 'PF' ? PF_RULES : FR_RULES;
}
