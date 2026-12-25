// DP Assistant — Validation d'une palanquée (Code du sport, plongée subaquatique)
//
// Module pur, sans dépendance React. Les tableaux réglementaires (annexes
// III-15 a à III-18 c) sont dans ./cds-tables.ts ; ce module les applique.
// Les helpers (rangs, qualifications, contexte de palanquée) sont dans
// ./pal-helpers.ts.
//
// Chaque issue porte un `code` stable (partagé avec backend/lib/Rules.php et
// tests/fixtures/pal-rules.json), une référence `ref` au texte et les `ids`
// des membres concernés (mise en évidence dans l'interface).

import type { AddIssue, Answers, DiversById, Issue, PalType } from './types.ts';
import type { DpInput, PalInput, PalRulesContext } from './pal-helpers.ts';
import { getPalType } from './aptitudes.ts';
import { ENS_LEVELS, memberId, resolveMembres, buildContext } from './pal-helpers.ts';
import {
  checkBassin,
  checkDepthByAptitude,
  checkAptitudesJustified,
  checkMedical,
  checkAirLimit,
  checkLegacyTrimixRoles,
} from './cds/general-checks.ts';
import { checkTrimix } from './cds/trimix-checks.ts';
import {
  checkEnseignement,
  checkExplorationEncadree,
  checkAutonomie,
  checkNitroxQuals,
} from './cds/air-nitrox-checks.ts';
import { checkDp } from './cds/dp-checks.ts';

// API publique historique de ce module (helpers déplacés dans ./pal-helpers.ts).
export {
  ENS_LEVELS,
  getMaxEnsLevel,
  peLevel,
  paLevel,
  diverFullName,
  hasGasQual,
  highestGasQual,
  gasQualSummary,
  derivePalMode,
  isBassinDerogation,
  palGas,
  withDecoO2,
} from './pal-helpers.ts';

function checkComposition(ctx: PalRulesContext, add: AddIssue) {
  if (ctx.bassin) {
    checkBassin(ctx, add);
    return;
  }
  if (ctx.gas.trimix) {
    checkTrimix(ctx, add);
    return;
  }
  checkDepthByAptitude(ctx, add);
  if (ctx.mode === 'enseignement') checkEnseignement(ctx, add);
  else if (ctx.encadrant) checkExplorationEncadree(ctx, add);
  else checkAutonomie(ctx, add);
}

const PAL_TYPE_LABELS: Record<PalType, string> = {
  bapteme: 'baptême',
  formation: 'enseignement',
  guidee: 'exploration encadrée',
  exploration: 'exploration en autonomie',
};

/**
 * Validation complète d'une palanquée.
 * @param pal { membres, profMax, melanges, mode?, o2? }
 * @param diversById { diverId -> plongeur }
 * @param answers { milieu, date, dp_qual, site_prof_max, ... }
 * @param dp plongeur DP { niveau_encadrant, nitrox, trimix }
 */
export function validatePal(pal: PalInput, diversById: DiversById, answers: Answers, dp: DpInput): Issue[] {
  const issues: Issue[] = [];
  const add: AddIssue = (tone, code, text, ref = null, ids = []) => {
    issues.push({ tone, code, text, ref, ids });
  };

  const membres = resolveMembres(pal, diversById);
  if (membres.length === 0) {
    add('warn', 'PAL_EMPTY', 'Palanquée vide.');
    return issues;
  }
  if (membres.length === 1) {
    add('err', 'PAL_SOLO', 'Une palanquée compte au moins deux plongeurs.', 'A322-73');
  }
  const sans = membres.filter((m) => !m.aptitude);
  if (sans.length > 0) {
    add(
      'err',
      'APT_MISSING',
      `${sans.length} membre(s) sans aptitude sélectionnée — veuillez compléter avant de continuer.`,
      null,
      sans.map(memberId),
    );
    return issues;
  }
  if (!(Number(pal.profMax) > 0)) {
    add(
      'err',
      'PROF_MISSING',
      "Profondeur maximale prévue non renseignée : l'espace d'évolution ne peut pas être contrôlé.",
      'A322-72',
    );
    return issues;
  }
  if ((pal.melanges || []).length === 0) {
    add('warn', 'GAS_NONE', "Aucun mélange respiratoire sélectionné : la palanquée est considérée à l'air.");
  }

  const ctx = buildContext(pal, membres, answers, dp);
  if (ctx.pal.mode === 'exploration' && ctx.mode === 'enseignement') {
    add(
      'warn',
      'MODE_BAPTEME',
      "Un baptême relève de l'enseignement : la palanquée est traitée en enseignement.",
      'III-16 a',
    );
  } else if (
    !ctx.pal.mode &&
    ctx.encadrant &&
    ENS_LEVELS.includes(ctx.encadrant.aptitude) &&
    !ctx.membres.some((m) => m.aptitude === 'Baptême')
  ) {
    add(
      'warn',
      'MODE_IMPLICIT',
      "Préciser s'il s'agit d'enseignement ou d'exploration (traitée en enseignement par défaut).",
      'A322-75',
    );
  }
  checkAptitudesJustified(ctx, add);
  checkMedical(ctx, add);
  checkAirLimit(ctx, add);
  checkLegacyTrimixRoles(ctx, add);
  checkComposition(ctx, add);
  checkNitroxQuals(ctx, add);
  checkDp(ctx, add);

  if (!issues.some((i) => i.tone === 'err')) {
    add('ok', 'OK', `Composition conforme — ${PAL_TYPE_LABELS[getPalType(pal.membres, ctx.mode)]}.`);
  }
  return issues;
}
