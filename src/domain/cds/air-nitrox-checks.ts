// Air et nitrox en milieu naturel : enseignement, exploration encadrée,
// autonomie. Portage PHP : backend/lib/Cds/AirNitroxChecks.php.

import type { AddIssue, MembreResolu } from '../types.ts';
import type { PalRulesContext } from '../pal-helpers.ts';
import { getDiverAptitudes } from '../aptitudes.ts';
import {
  tables,
  peLevel,
  paLevel,
  ensRank,
  personRank,
  memberName,
  memberId,
  isDebutant,
  hasGasQual,
  isGpQualified,
  ageAt,
  spaceFor,
} from '../pal-helpers.ts';
import { effectifEncadres, checkExtras } from './general-checks.ts';

export function checkEnseignement(ctx: PalRulesContext, add: AddIssue) {
  const table = ctx.gas.nitrox ? tables().NITROX_ENSEIGNEMENT : tables().AIR_ENSEIGNEMENT;
  const ref = ctx.gas.nitrox ? 'III-17 b' : 'III-16 a';
  const space = spaceFor(ctx.profMax, table);
  if (space === null) return;
  const row = table[space];
  const enc = ctx.encadrant;
  if (!enc) {
    add('err', 'ENS_NO_ENSEIGNANT', 'Enseignement : un enseignant (E1 → E4) doit encadrer la palanquée.', ref);
  } else if (personRank(enc) < ensRank(row.minE)) {
    add(
      'err',
      'ENS_LEVEL',
      `Enseignement${ctx.gas.nitrox ? ' au nitrox' : ''} dans l'espace 0-${space} m : encadrant ${row.minE} minimum (actuellement ${enc.aptitude}).`,
      ref,
      [memberId(enc)],
    );
  }
  const baptises = ctx.encadres.filter((m: MembreResolu) => m.aptitude === 'Baptême');
  if (baptises.length > 0) {
    // La profondeur (0-6 m) est contrôlée par APT_DEPTH (aptitude « Baptême »).
    if (ctx.encadres.length > (row.maxBapteme || 1)) {
      add(
        'err',
        'EFFECTIF_BAPTEME',
        `Baptême : 1 baptisé par encadrant (${ctx.encadres.length} plongeurs encadrés).`,
        ref,
        ctx.encadres.map(memberId),
      );
    }
  } else if (effectifEncadres(ctx, row) > row.max) {
    add(
      'err',
      'EFFECTIF_ENCADRES',
      `Enseignement : ${row.max} plongeurs maximum par encadrant (${ctx.encadres.length} actuellement).`,
      ref,
      ctx.encadres.map(memberId),
    );
  }
  if (ctx.gas.nitrox) checkNitroxEleves(ctx, space, ref, add);
  checkExtras(ctx, row, ref, add);
}

// III-17 b : seuls baptêmes et débutants de 0-6 m ne justifient pas d'aptitude PE.
function checkNitroxEleves(ctx: PalRulesContext, space: number, ref: string, add: AddIssue) {
  const debutants = ctx.encadres.filter(isDebutant);
  if (debutants.length > 0 && space > 6) {
    add(
      'err',
      'NX_DEBUTANT',
      "Nitrox en enseignement : débutants dans l'espace de 0 à 6 m uniquement.",
      ref,
      debutants.map(memberId),
    );
  }
}

export function checkExplorationEncadree(ctx: PalRulesContext, add: AddIssue) {
  const table = ctx.gas.nitrox ? tables().NITROX_EXPLORATION : tables().AIR_EXPLORATION;
  const ref = ctx.gas.nitrox ? 'III-17 c' : 'III-16 b';
  const space = spaceFor(ctx.profMax, table);
  if (space === null) return;
  const row = table[space];
  const enc = ctx.encadrant;
  if (!enc) return;
  // Compétence de la personne (III-16 b « E3 ou GP ou P4 »), pas seulement du rôle choisi.
  const competent = personRank(enc) >= ensRank(row.minE) || (row.gp && isGpQualified(enc));
  if (!competent) {
    const needed = row.gp ? `${row.minE}, GP ou P4` : row.minE;
    add(
      'err',
      'EXPLO_COMPETENCE',
      `Exploration encadrée dans l'espace 0-${space} m : encadrant ${needed} minimum (actuellement ${enc.aptitude}).`,
      ref,
      [memberId(enc)],
    );
  }
  const debutants = ctx.encadres.filter(isDebutant);
  if (debutants.length > 0 && (ctx.gas.nitrox || ctx.profMax > 6)) {
    add(
      'err',
      'DEBUTANT_EXPLO',
      "Débutants en exploration : espace de 0 à 6 m, à l'air uniquement.",
      ref,
      debutants.map(memberId),
    );
  }
  if (effectifEncadres(ctx, row) > row.max) {
    add(
      'err',
      'EFFECTIF_ENCADRES',
      `Exploration encadrée : ${row.max} plongeurs maximum par encadrant (${ctx.encadres.length} actuellement).`,
      ref,
      ctx.encadres.map(memberId),
    );
  }
  checkExtras(ctx, row, ref, add);
}

export function checkAutonomie(ctx: PalRulesContext, add: AddIssue) {
  const ref = 'III-16 b';
  const encadresOnly = ctx.membres.filter((m: MembreResolu) => m.aptitude === 'Baptême' || isDebutant(m));
  if (encadresOnly.length > 0) {
    add(
      'err',
      'AUTO_ENCADREMENT',
      'Baptême ou débutant : un encadrant est obligatoire.',
      ref,
      encadresOnly.map(memberId),
    );
  }
  const pe = ctx.membres.filter((m: MembreResolu) => peLevel(m.aptitude) !== null && !isDebutant(m));
  if (pe.length > 0) {
    add(
      'err',
      'AUTO_PE',
      "Plongeurs encadrés (PE) sans encadrant : un GP ou un enseignant est obligatoire, sinon choisir l'aptitude PA.",
      ref,
      pe.map(memberId),
    );
  }
  if (ctx.membres.length > tables().AUTONOMIE_MAX) {
    add('err', 'AUTO_EFFECTIF', `Palanquée autonome : 3 plongeurs maximum (${ctx.membres.length} actuellement).`, ref);
  }
  checkAutonomieAges(ctx, add);
}

// A322-73 : l'âge minimal dépend de l'espace d'évolution (profondeur prévue),
// pas de l'aptitude PA choisie ; 18 ans au-delà de 40 m (A322-89) et au trimix.
export function checkAutonomieAges(ctx: PalRulesContext, add: AddIssue) {
  const minAges = tables().AUTONOMIE_AGE_MIN;
  const space = spaceFor(ctx.profMax, minAges) ?? 60;
  for (const m of ctx.membres) {
    const autonome = paLevel(m.aptitude) !== null || m.aptitude.startsWith('PTH');
    if (!autonome || m._bapteme) continue;
    const minAge = ctx.gas.trimix ? 18 : minAges[space];
    const ref = space === 60 || ctx.gas.trimix ? 'A322-73 / A322-89' : 'A322-73';
    const age = ageAt(m.diver?.date_naissance, ctx.date);
    if (age === null) {
      add(
        'warn',
        'AGE_UNKNOWN',
        `${memberName(m)} : date de naissance non renseignée — autonomie à ${ctx.profMax} m à partir de ${minAge} ans.`,
        ref,
        [memberId(m)],
      );
    } else if (age < minAge) {
      add(
        'err',
        'AGE_AUTONOMIE',
        `${memberName(m)} (${age} ans) : autonomie à ${ctx.profMax} m${ctx.gas.trimix ? ' au trimix' : ''} à partir de ${minAge} ans.`,
        ref,
        [memberId(m)],
      );
    }
  }
}

export function checkNitroxQuals(ctx: PalRulesContext, add: AddIssue) {
  if (!ctx.gas.nitrox) return;
  const ensSpace = spaceFor(ctx.profMax, tables().NITROX_ENSEIGNEMENT);
  const ensRow = ensSpace === null ? undefined : tables().NITROX_ENSEIGNEMENT[ensSpace];
  const needPN = ctx.mode !== 'enseignement' || !!ensRow?.elevePN;
  for (const m of ctx.encadres) {
    if (m._bapteme) continue;
    const hasPN = hasGasQual(m.diver, 'PN');
    if (needPN && !hasPN) {
      add('err', 'NX_PN', `${memberName(m)} : plongée au nitrox → aptitude PN requise.`, 'A322-95', [memberId(m)]);
    } else if (ctx.gas.nx40plus && !hasGasQual(m.diver, 'PN-C')) {
      // PN couvre ≤ 40 % d'O₂ (III-17 a) ; seul un élève PN en formation PN-C est toléré.
      const enFormation = ctx.mode === 'enseignement' && hasPN;
      add(
        enFormation ? 'warn' : 'err',
        'NX_PNC',
        `${memberName(m)} : nitrox > 40 % d'O₂ → aptitude PN-C.`,
        'III-17 a',
        [memberId(m)],
      );
    } else if (ctx.gas.nx40plus) {
      checkPncAptitudes(m, add);
    }
  }
  if (ctx.encadrant && !hasGasQual(ctx.encadrant.diver, 'PN-C')) {
    add('err', 'NX_ENCADRANT', `${memberName(ctx.encadrant)} : encadrant au nitrox → PN-C requis.`, 'A322-74', [
      memberId(ctx.encadrant),
    ]);
  }
  // Seul le gaz fond est soumis à la MOD : pas le nitrox de décompression
  // (Nx > 40 % avec un autre gaz, ou nitrox au trimix).
  if (ctx.gas.bottomNitrox) checkPpO2(ctx, add);
}

/**
 * III-17 a : le PN-C suppose PE-40 en palanquée encadrée, PA-40 en autonomie
 * (aptitudes acquises, sans le bonus de formation).
 */
function checkPncAptitudes(m: MembreResolu, add: AddIssue) {
  const autonome = paLevel(m.aptitude) !== null;
  const req = autonome ? 'PA40' : 'PE40';
  const apts = getDiverAptitudes(m.diver, false);
  if (apts.includes(req) || apts.includes(autonome ? 'PA60' : 'PE60')) return;
  add(
    'err',
    'NX_PNC_APT',
    `${memberName(m)} : PN-C → aptitude ${autonome ? 'PA-40' : 'PE-40'} requise (nitrox > 40 % d'O₂).`,
    'III-17 a',
    [memberId(m)],
  );
}

/** A322-92 : PpO₂ ≤ 1,6 bar ⇒ profondeur maximale d'utilisation du gaz fond. */
function checkPpO2(ctx: PalRulesContext, add: AddIssue) {
  const o2 = Number(ctx.pal.o2);
  if (o2 >= 100) {
    add(
      'err',
      'O2_PUR_FOND',
      'Oxygène pur : utilisable en recycleur ou en décompression, pas comme gaz fond en circuit ouvert.',
      'A322-90',
    );
    return;
  }
  // Un O₂ > 40 % avec un Nx ≤ 40 % au fond est celui du gaz de déco.
  if (!(o2 > 21 && o2 <= ctx.gas.bottomO2Max)) {
    add(
      'warn',
      'O2_UNKNOWN',
      "Nitrox : renseigner le % d'O₂ du gaz fond pour contrôler la profondeur maximale d'utilisation.",
      'A322-92',
    );
    return;
  }
  const mod = Math.floor((tables().LIMITS.PPO2_MAX / (o2 / 100) - 1) * 10 + 1e-9);
  if (ctx.profMax > mod) {
    add(
      'err',
      'PPO2_MAX',
      `Nitrox ${o2} % : profondeur maximale d'utilisation ${mod} m (PpO₂ 1,6 bar) — palanquée à ${ctx.profMax} m.`,
      'A322-92',
    );
  }
}
