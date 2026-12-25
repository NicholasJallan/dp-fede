// Contrôles transverses d'une palanquée : aptitudes justifiées, certificat
// médical, profondeur, limite de l'air, encadrants supplémentaires, bassin de
// 6 m au plus (A322-98). Portage PHP : backend/lib/Cds/PalChecks.php.

import type { AddIssue, MembreResolu } from '../types.ts';
import type { SpaceRow } from '../cds-tables.ts';
import type { PalRulesContext } from '../pal-helpers.ts';
import { getDiverAptitudes, aptitudeMaxDepth } from '../aptitudes.ts';
import {
  ENS_LEVELS,
  tables,
  getMaxEnsLevel,
  isEncadrantRole,
  personRank,
  memberName,
  memberId,
  isDebutant,
  hasGasQual,
  isGpQualified,
  calendarDate,
} from '../pal-helpers.ts';

export function checkAptitudesJustified(ctx: PalRulesContext, add: AddIssue) {
  const palContext = { maxEnsLevel: getMaxEnsLevel(ctx.membres), mode: ctx.bonusMode };
  for (const m of ctx.membres) {
    if (m._bapteme) continue;
    const allowed = getDiverAptitudes(m.diver, false, palContext);
    if (!allowed.includes(m.aptitude)) {
      add(
        'err',
        'APT_NOT_JUSTIFIED',
        `${memberName(m)} : aptitude ${m.aptitude} non justifiée par ses brevets pour cette palanquée.`,
        'A322-77',
        [memberId(m)],
      );
    }
  }
}

export function checkMedical(ctx: PalRulesContext, add: AddIssue) {
  for (const m of ctx.membres) {
    if (m._bapteme) continue;
    if (!m.diver?.medical) {
      add('warn', 'MEDICAL_MISSING', `${memberName(m)} : date du certificat médical non renseignée.`, null, [
        memberId(m),
      ]);
      continue;
    }
    const expiry = calendarDate(m.diver.medical);
    if (!expiry) continue;
    expiry.setFullYear(expiry.getFullYear() + 1);
    if (expiry < ctx.date) {
      add(
        'err',
        'MEDICAL_EXPIRED',
        `Certificat médical de ${memberName(m)} expiré (émis le ${m.diver.medical}, valable jusqu'au ${expiry.toLocaleDateString('fr-FR')}).`,
        null,
        [memberId(m)],
      );
    }
  }
}

export function checkDepthByAptitude(ctx: PalRulesContext, add: AddIssue) {
  for (const m of ctx.encadres) {
    const limit = aptitudeMaxDepth(m.aptitude);
    if (ctx.profMax > limit) {
      add(
        'err',
        'APT_DEPTH',
        `${m.aptitude} de ${memberName(m)} limité à ${limit} m (palanquée à ${ctx.profMax} m).`,
        'A322-73',
        [memberId(m)],
      );
    }
  }
}

export function checkAirLimit(ctx: PalRulesContext, add: AddIssue) {
  if (ctx.gas.trimix && !ctx.gas.air) return;
  if (ctx.profMax > tables().LIMITS.AIR_MAX) {
    add('err', 'AIR_60', `Plongée à l'air ou au nitrox limitée à 60 m (palanquée à ${ctx.profMax} m).`, 'A322-76');
  }
}

/**
 * Effectif encadré hors plongeur supplémentaire : un GP / P4 inscrit avec
 * une aptitude PE (+ PN-C au nitrox) peut tenir le rôle du (*) s'il n'y a pas
 * déjà d'extra.
 */
export function effectifEncadres(ctx: PalRulesContext, row: SpaceRow) {
  const n = ctx.encadres.length;
  // Au nitrox, le (*) doit aussi justifier PN-C (III-17 b/c).
  const canBeExtra = (m: MembreResolu) => isGpQualified(m) && (!ctx.gas.nitrox || hasGasQual(m.diver, 'PN-C'));
  if (row.extra && ctx.extras.length === 0 && n > row.max && ctx.encadres.some(canBeExtra)) return n - 1;
  return n;
}

export function checkExtras(ctx: PalRulesContext, row: SpaceRow, ref: string, add: AddIssue) {
  if (ctx.extras.length === 0) return;
  const ids = ctx.extras.map(memberId);
  if (!row || !row.extra) {
    add('err', 'EXTRA_NOT_ALLOWED', "Pas de plongeur supplémentaire dans cet espace d'évolution.", ref, ids);
    return;
  }
  if (ctx.extras.length > 1) {
    add(
      'err',
      'EXTRA_TOO_MANY',
      "Un seul plongeur supplémentaire (GP ou P4) est admis en plus de l'encadrant.",
      ref,
      ids,
    );
  }
  for (const m of ctx.extras.filter((x) => !isGpQualified(x))) {
    add('err', 'EXTRA_NOT_GP', `${memberName(m)} : le plongeur supplémentaire doit être au minimum GP ou P4.`, ref, [
      memberId(m),
    ]);
  }
  if (ctx.gas.nitrox) {
    for (const m of ctx.extras.filter((x) => !hasGasQual(x.diver, 'PN-C'))) {
      add('err', 'EXTRA_NX', `${memberName(m)} : plongeur supplémentaire au nitrox → PN-C requis.`, 'III-17 b/c', [
        memberId(m),
      ]);
    }
  }
}

export function checkBassin(ctx: PalRulesContext, add: AddIssue) {
  const ref = 'A322-98';
  const baptises = ctx.membres.filter((m: MembreResolu) => m.aptitude === 'Baptême');
  const debutants = ctx.membres.filter(isDebutant);
  const canBaptize = ctx.membres.some(
    (m: MembreResolu) => isEncadrantRole(m.aptitude) && (ENS_LEVELS.includes(m.aptitude) || isGpQualified(m)),
  );
  if (baptises.length > 0 && !canBaptize) {
    add(
      'err',
      'BASSIN_BAPTEME',
      "Baptême en piscine / fosse : un enseignant, un GP ou un P4 doit l'effectuer.",
      ref,
      baptises.map(memberId),
    );
  }
  if (debutants.length > 0 && !ctx.encadrant) {
    add(
      'err',
      'BASSIN_DEBUTANT',
      'Débutants : un encadrant est requis (seuls les PE-12 peuvent être autonomes).',
      ref,
      debutants.map(memberId),
    );
  } else if (
    debutants.length > 0 &&
    ctx.mode === 'enseignement' &&
    !ctx.membres.some((m: MembreResolu) => personRank(m) > 0)
  ) {
    add(
      'err',
      'BASSIN_DEBUTANT',
      'Débutants en formation : un enseignant (E1 → E4) est requis.',
      ref,
      debutants.map(memberId),
    );
  }
  if (ctx.encadrant && ctx.encadres.length > 4) {
    add(
      'warn',
      'BASSIN_EFFECTIF',
      `${ctx.encadres.length} plongeurs pour un encadrant : au-delà de 4, vérifier que la surveillance reste assurée.`,
      ref,
    );
  }
}

export function checkLegacyTrimixRoles(ctx: PalRulesContext, add: AddIssue) {
  if (ctx.gas.trimix) return;
  const pth = ctx.membres.filter((m: MembreResolu) => m.aptitude === 'PTH70' || m.aptitude === 'PTH120');
  if (pth.length > 0) {
    add(
      'err',
      'TX_ROLE_NO_GAS',
      'Aptitude PTH choisie sans mélange trimix déclaré pour la palanquée.',
      'A322-96',
      pth.map(memberId),
    );
  }
}
