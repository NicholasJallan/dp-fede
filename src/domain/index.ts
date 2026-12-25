// DP Assistant — Point d'entrée du domaine métier (règles FFESSM / Code du sport).
//
// Modules purs, sans React ni DOM : importables tels quels par le bundle
// navigateur et par les tests Node (node --test).

export { CDS } from './cds-tables.ts';
export { REGLEMENTATION } from './reglementation.ts';
export {
  APTITUDE_MAP,
  getDpMaxDepth,
  getFormationBonusAptitudes,
  getDiverAptitudes,
  aptitudeMaxDepth,
  getPalType,
  getAvailableMelanges,
} from './aptitudes.ts';
export { CDS_ARTICLES, parseCdsRefs } from './cds-articles.ts';
export {
  LEVELS,
  PAL_TYPE_LABELS,
  STRUCTURE_LABELS,
  JURISDICTION_LABELS,
  structureLabels,
  structureLabel,
} from './levels.ts';
export {
  DIPLOMES_PRO,
  diplomeProLabel,
  diplomeProLevel,
  isCadrePro,
  encadrantLevel,
  diverForCadre,
  dpDiplomeProRequis,
} from './encadrement.ts';
export { QUESTIONS } from './questions.ts';
export { CHECKLIST_RULES } from './checklist.ts';
export { matchCondition } from './conditions.ts';
export { getMilieuType, isMilieuNaturel, reglesMilieuNaturel } from './milieu.ts';
export { sortMembresForFiche } from './fiche.ts';
export {
  MOTIF_MAX,
  abandonOf,
  activeMembers,
  applyAbandons,
  formatAbandon,
  isPalAbandoned,
  memberKey,
  palAbandonHeure,
  withoutAbandons,
} from './abandons.ts';
export { PALIER_DEPTHS, initialPaliers, paliersDone, paliersTotal, formatPaliers } from './paliers.ts';
export {
  getEmergencyInfo,
  defaultUrgenceNumber,
  resolveUrgenceNumber,
  URGENCE_PAR_PAYS,
  URGENCE_INCONNUE,
} from './emergency.ts';
export { computePalHardLimit, clampProfMax } from './depth-clamp.ts';
export {
  JURISDICTIONS,
  DEFAULT_JURISDICTION,
  normalizeJurisdiction,
  jurisdictionForCountry,
  resolveJurisdiction,
  diveJurisdiction,
} from './jurisdiction.ts';
export { rulesFor } from './rules-for.ts';
export { ageAt, calendarDate } from './pal-helpers.ts';
export { PF_CODES, pfFromFr, pfProfile } from './pf/pf-profile.ts';
export { validatePalPf } from './pf/pf-rules.ts';
export { PF_CHECKLIST_RULES } from './pf/pf-checklist.ts';
export { diveLoadEntries, pfDailyQuotaIssues } from './pf/pf-quota.ts';
export {
  pfRolesFor,
  pfRoleMaxDepth,
  pfDpMaxDepth,
  pfPalHardLimit,
  pfPalMode,
  pfPalType,
  pfAvailableMelanges,
  pfIsDpCandidate,
  pfIsEnseignantRole,
} from './pf/pf-ui.ts';
export { minDtr, dtrForProf } from './dtr.ts';
export {
  validatePal,
  derivePalMode,
  getMaxEnsLevel,
  peLevel,
  paLevel,
  diverFullName,
  isBassinDerogation,
  hasGasQual,
  highestGasQual,
  gasQualSummary,
  palGas,
  withDecoO2,
  ENS_LEVELS,
} from './pal-rules.ts';
