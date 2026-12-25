// Directeur de plongée (III-15 a, A322-72, A322-98). Portage PHP :
// backend/lib/Cds/DpChecks.php.

import type { AddIssue } from '../types.ts';
import type { DpQualif } from '../cds-tables.ts';
import type { PalRulesContext } from '../pal-helpers.ts';
import { tables, hasGasQual } from '../pal-helpers.ts';

export function checkDp(ctx: PalRulesContext, add: AddIssue) {
  const level = ctx.dp?.niveau_encadrant || ctx.answers.dp_qual || '';
  const q = tables().DP_QUALIF[level];
  if (!level) {
    add('warn', 'DP_MISSING', 'Directeur de plongée non désigné.', 'A322-72');
    return;
  }
  if (!q) {
    add(
      'err',
      'DP_NOT_QUALIFIED',
      `Le directeur de plongée (${level}) n'a pas de qualification de l'annexe III-15 a.`,
      'A322-72',
    );
    return;
  }
  if (ctx.dp?.dp_diplome_pro_requis) {
    add(
      'err',
      'DP_DIPLOME_PRO',
      `Structure commerciale (SCA) : le DP doit être titulaire d'un diplôme d'État (DP actuel ${level}, sans diplôme pro).`,
      'L212-1',
    );
  }
  if (ctx.bassin && !q.bassin) {
    add('err', 'DP_QUAL_MILIEU', `Piscine / fosse ≤ 6 m : DP enseignant E1 minimum (DP actuel ${level}).`, 'A322-98');
  } else if (!ctx.bassin && !q.naturel) {
    add(
      'err',
      'DP_QUAL_MILIEU',
      `Milieu naturel (ou fosse > 6 m) : DP P5/DPE, E3 (MF1) ou E4 (MF2) — DP actuel ${level}.`,
      'III-15 a',
    );
  }
  if (ctx.mode === 'enseignement' && !q.enseignement) {
    add('err', 'DP_MODE', `Un DP ${level} ne dirige que des plongées d'exploration.`, 'III-15 a');
  }
  if (ctx.gas.nitrox && !hasGasQual(ctx.dp, 'PN-C')) {
    add('err', 'DP_GAS', 'Plongée au nitrox : le DP doit justifier PN-C.', 'A322-72');
  }
  if (ctx.gas.trimix) {
    checkDpTrimix(ctx, q, level, add);
  } else if (ctx.mode === 'enseignement' && q.airEnseignement && ctx.profMax > q.airEnseignement) {
    add(
      'err',
      'DP_DEPTH',
      `DP ${level} : enseignement limité à ${q.airEnseignement} m (palanquée à ${ctx.profMax} m).`,
      'III-15 a',
    );
  }
}

function checkDpTrimix(ctx: PalRulesContext, q: DpQualif, level: string, add: AddIssue) {
  if (!q.trimix) {
    add('err', 'DP_GAS', `Plongée au trimix : DP E3 (MF1) ou E4 (MF2) requis — DP actuel ${level}.`, 'III-15 a');
  } else {
    const max = q.trimix[ctx.mode === 'enseignement' ? 'enseignement' : 'exploration'];
    if (ctx.profMax > max) {
      add(
        'err',
        'DP_DEPTH',
        `DP ${level} : trimix en ${ctx.mode} limité à ${max} m (palanquée à ${ctx.profMax} m).`,
        'III-15 a',
      );
    }
  }
  if (!hasGasQual(ctx.dp, 'PTH-120')) {
    add('err', 'DP_GAS', 'Plongée au trimix : le DP doit justifier PTH-120.', 'A322-72');
  }
}
