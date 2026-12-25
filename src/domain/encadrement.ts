// DP Assistant — Niveau d'encadrement selon le cadre de la plongée.
//
// Un encadrant peut tenir ses prérogatives de deux sources :
// - ses brevets fédéraux (MF1 = E3, MF2 / BEPPA = E4), valables dans le
//   cadre associatif : c'est `niveau_encadrant` ;
// - son diplôme d'État (annexe III-15 b) : `diplome_pro`, seul valable
//   quand il encadre contre rémunération, en structure commerciale (SCA).
// Le DEJEPS seul donne E3 ; complété du certificat complémentaire (obtenu à
// la demande par équivalence avec le MF2) ou obtenu avant la réforme, E4.
//
// Le BPJEPS donne E2 : enseignement 0-20 m, exploration 0-40 m, DP seulement
// en piscine ou fosse de 6 m au plus (annexe II-1, A322-98).
//
// Exemple : MF1 + BEPPA + DEJEPS sans CC → E4 en club, E3 en SCA.
// En SCA, seul le titulaire d'un diplôme d'État peut être DP (L212-1) : ni un
// P5 / DPE, ni un enseignant fédéral (E1 → E4) sans diplôme pro. En club, N5
// et E1 → E4 dirigent selon leurs prérogatives (III-15 a).
// Portage PHP : backend/lib/Encadrement.php.

import { CDS } from './cds-tables.ts';

import type { Diver, NiveauEncadrant } from './types.ts';

/** Diplômes professionnels : code stocké → libellé et niveau E (III-15 b). */
export const DIPLOMES_PRO: Readonly<Record<string, { label: string; level: NiveauEncadrant }>> = Object.freeze({
  BPJEPS: { label: 'BPJEPS', level: 'E2' },
  BEES1: { label: 'BEES1', level: 'E3' },
  BEES2: { label: 'BEES2', level: 'E4' },
  DEJEPS: { label: 'DEJEPS E3', level: 'E3' },
  'DEJEPS-E4': { label: 'DEJEPS E4 (CC ou avant réforme)', level: 'E4' },
  DESJEPS: { label: 'DESJEPS', level: 'E4' },
  Autre: { label: 'Autre', level: null },
});

/** @returns libellé affichable ('' sans diplôme) */
export function diplomeProLabel(code: string | null | undefined): string {
  if (!code) return '';
  return DIPLOMES_PRO[code]?.label || code;
}

/** @returns niveau E donné par le diplôme pro, null si aucun */
export function diplomeProLevel(code: string | null | undefined): NiveauEncadrant {
  if (!code) return null;
  return DIPLOMES_PRO[code]?.level || null;
}

/** Cadre professionnel : la structure est commerciale (SCA). */
export function isCadrePro(structureType: string | null | undefined): boolean {
  return structureType === 'sca';
}

const rank = (lvl: string | null | undefined) => CDS.ENS_RANK[lvl || ''] || 0;

/**
 * Niveau encadrant retenu dans le cadre de la plongée.
 * - Associatif : le plus élevé du niveau fédéral et du diplôme pro.
 * - Pro : le niveau du diplôme pro ; sans diplôme pro qualifiant, le niveau
 *   fédéral (l'app ne sait pas si l'encadrant est rémunéré).
 */
export function encadrantLevel(diver: Partial<Diver> | null | undefined, cadrePro: boolean): NiveauEncadrant {
  const ne = diver?.niveau_encadrant || null;
  const pro = diplomeProLevel(diver?.diplome_pro);
  if (!pro) return ne;
  if (cadrePro) return pro;
  return rank(pro) > rank(ne) ? pro : ne;
}

/**
 * Candidat DP (N5, E1 → E4) sans diplôme professionnel reconnu en structure
 * commerciale : il ne peut pas être directeur de plongée (L212-1). « Autre »
 * ne compte pas : l'app ne peut pas en vérifier les prérogatives.
 */
export function dpDiplomeProRequis(diver: Partial<Diver> | null | undefined, cadrePro: boolean): boolean {
  const ne = diver?.niveau_encadrant || '';
  return cadrePro && !!CDS.DP_QUALIF[ne] && !diplomeProLevel(diver?.diplome_pro);
}

/**
 * Plongeur tel que vu par les règles de la plongée : `niveau_encadrant`
 * remplacé par le niveau du cadre. La valeur saisie à l'annuaire reste dans
 * `niveau_encadrant_annuaire` (relue par diverToForm avant toute écriture).
 * `dp_diplome_pro_requis` signale un candidat DP sans diplôme pro en SCA
 * (refusé comme DP par validatePal). Renvoie l'objet d'origine quand rien ne
 * change.
 * @template {Partial<Diver>} T
 */
export function diverForCadre<T extends Partial<Diver>>(diver: T, cadrePro: boolean): T {
  const level = encadrantLevel(diver, cadrePro);
  const levelChanged = level !== (diver.niveau_encadrant || null);
  const dpRefuse = dpDiplomeProRequis(diver, cadrePro);
  if (!levelChanged && !dpRefuse) return diver;
  return {
    ...diver,
    ...(levelChanged && { niveau_encadrant: level, niveau_encadrant_annuaire: diver.niveau_encadrant || null }),
    ...(dpRefuse && { dp_diplome_pro_requis: true }),
  };
}
