// Trimix et héliox (III-18 a à c). Portage PHP : backend/lib/Cds/TrimixChecks.php.

import type { AddIssue, MembreResolu } from '../types.ts';
import type { TrimixRow } from '../cds-tables.ts';
import type { PalRulesContext } from '../pal-helpers.ts';
import {
  tables,
  peLevel,
  airLevel,
  ensRank,
  personRank,
  memberName,
  memberId,
  isDebutant,
  hasGasQual,
  spaceFor,
} from '../pal-helpers.ts';
import { checkAutonomieAges } from './air-nitrox-checks.ts';

export function checkTrimix(ctx: PalRulesContext, add: AddIssue) {
  const publicInterdit = ctx.membres.filter((m: MembreResolu) => m.aptitude === 'Baptême' || isDebutant(m));
  if (publicInterdit.length > 0) {
    add('err', 'TX_PUBLIC', 'Trimix : interdit aux baptêmes et débutants.', 'III-18 a', publicInterdit.map(memberId));
  }
  if (ctx.mode === 'enseignement') return checkTrimixEnseignement(ctx, add);
  if (ctx.encadrant) return checkTrimixEncadre(ctx, add);
  return checkTrimixAutonome(ctx, add);
}

function checkTrimixEncadrant(ctx: PalRulesContext, row: TrimixRow, space: number, ref: string, add: AddIssue) {
  const enc = ctx.encadrant;
  if (!enc) {
    add('err', 'ENS_NO_ENSEIGNANT', 'Enseignement : un enseignant (E3 ou E4) doit encadrer la palanquée.', ref);
    return;
  }
  if (personRank(enc) < ensRank('E3')) {
    add('err', 'TX_GP', 'Trimix : un guide de palanquée ne peut pas encadrer (E3 ou E4 requis).', ref, [memberId(enc)]);
  } else if (personRank(enc) < ensRank(row.minE)) {
    add('err', 'TX_ENCADRANT', `Trimix dans l'espace 0-${space} m : encadrant ${row.minE} minimum.`, ref, [
      memberId(enc),
    ]);
  }
  if (!hasGasQual(enc.diver, row.encadrantQual)) {
    add('err', 'TX_ENCADRANT_QUAL', `${memberName(enc)} : encadrant ${row.encadrantQual} requis.`, ref, [
      memberId(enc),
    ]);
  }
  if (ctx.extras.length > 0) {
    add('err', 'EXTRA_NOT_ALLOWED', 'Trimix : pas de plongeur supplémentaire.', ref, ctx.extras.map(memberId));
  }
}

function checkTrimixMembers(ctx: PalRulesContext, airMin: number, qual: string, ref: string, add: AddIssue) {
  for (const m of ctx.encadres) {
    if (m._bapteme || isDebutant(m)) continue;
    if (airLevel(m.aptitude) < airMin) {
      add('err', 'TX_AIR', `${memberName(m)} : aptitude ${ctx.encadrant ? 'PE' : 'PA'}-${airMin} requise.`, ref, [
        memberId(m),
      ]);
    }
    if (!hasGasQual(m.diver, qual)) {
      add('err', 'TX_QUAL', `${memberName(m)} : ${qual} requis.`, ref, [memberId(m)]);
    }
  }
}

function checkTrimixEnseignement(ctx: PalRulesContext, add: AddIssue) {
  const ref = 'III-18 b';
  const space = spaceFor(ctx.profMax, tables().TRIMIX_ENSEIGNEMENT);
  if (space === null) {
    add('err', 'TX_DEPTH', 'Encadrement au trimix limité à 80 m.', 'A322-76');
    return;
  }
  const row = tables().TRIMIX_ENSEIGNEMENT[space];
  checkTrimixEncadrant(ctx, row, space, ref, add);
  checkTrimixMembers(ctx, row.eleveAir, row.eleveQual, ref, add);
  if (ctx.encadres.length > row.max) {
    add(
      'err',
      'EFFECTIF_ENCADRES',
      `Trimix : ${row.max} plongeurs maximum par encadrant.`,
      ref,
      ctx.encadres.map(memberId),
    );
  }
}

function checkTrimixEncadre(ctx: PalRulesContext, add: AddIssue) {
  const ref = 'III-18 c';
  const space = spaceFor(ctx.profMax, tables().TRIMIX_EXPLORATION);
  if (space === null) {
    add('err', 'TX_DEPTH', 'Encadrement au trimix limité à 80 m.', 'A322-76');
    return;
  }
  const row = tables().TRIMIX_EXPLORATION[space];
  checkTrimixEncadrant(ctx, row, space, ref, add);
  checkTrimixMembers(ctx, row.air, row.qual, ref, add);
  if (ctx.encadres.length > row.max) {
    add(
      'err',
      'EFFECTIF_ENCADRES',
      `Trimix : ${row.max} plongeurs maximum par encadrant.`,
      ref,
      ctx.encadres.map(memberId),
    );
  }
}

function checkTrimixAutonome(ctx: PalRulesContext, add: AddIssue) {
  const ref = 'III-18 c';
  const space = spaceFor(ctx.profMax, tables().TRIMIX_AUTONOMIE);
  if (space === null) {
    add('err', 'TX_DEPTH', 'Plongée autonome au trimix limitée à 120 m.', 'A322-76');
    return;
  }
  const row = tables().TRIMIX_AUTONOMIE[space];
  const pe = ctx.membres.filter((m: MembreResolu) => peLevel(m.aptitude) !== null);
  if (pe.length > 0) {
    add(
      'err',
      'AUTO_PE',
      "Plongeurs encadrés (PE) sans encadrant : choisir l'aptitude PA ou ajouter un encadrant.",
      ref,
      pe.map(memberId),
    );
  }
  checkTrimixMembers(ctx, row.air, row.qual, ref, add);
  if (ctx.membres.length > tables().AUTONOMIE_MAX) {
    add('err', 'AUTO_EFFECTIF', `Palanquée autonome : 3 plongeurs maximum (${ctx.membres.length} actuellement).`, ref);
  }
  checkAutonomieAges(ctx, add);
}
