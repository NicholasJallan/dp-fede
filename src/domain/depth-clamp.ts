// DP Assistant — calcul partagé du plafond de profondeur d'une palanquée.
//
// Ce calcul était dupliqué dans screen-palanquees.tsx (addToPal, setAptitude,
// updateProfMax, addPalAndAddDiver). Une seule source de vérité ici.
//
// La profondeur max effective d'une palanquée est le minimum de :
//   - l'aptitude la plus restrictive parmi ses membres (`aptitudeMaxDepth`),
//     sauf au trimix où l'espace dépend des qualifications PTH (validation)
//   - la limite absolue du gaz (A322-76 : air/nitrox 60 m, trimix 80/120 m)
//   - la profondeur max du DP pour ce type de palanquée (`getDpMaxDepth`)
//
// Si aucune limite n'est définie, on retourne la valeur courante intacte.
import type { Diver, PalType } from './types.ts';

const finiteOr = (value: number | undefined, fallback: number) =>
  value !== undefined && Number.isFinite(value) ? value : fallback;

/**
 * Calcule le plafond effectif de profondeur pour une palanquée.
 * Dépendances injectées explicitement → testable en isolation.
 * @param args.membres Membres de la palanquée { aptitude }
 * @param args.dp Objet plongeur DP (peut être null)
 * @param args.sessionMax Profondeur max session (Infinity si non définie)
 * @param args.aptitudeMaxDepth (apt) => meters
 * @param args.getPalType (membres) => 'bapteme'|'formation'|'guidee'|'exploration'
 * @param args.getDpMaxDepth (palType, dp) => meters
 * @param args.melanges Mélanges de la palanquée
 * @param args.mode 'enseignement' | 'exploration'
 * @returns Plafond effectif (peut être Infinity)
 */
export function computePalHardLimit({
  membres,
  dp,
  sessionMax,
  siteMax,
  aptitudeMaxDepth,
  getPalType,
  getDpMaxDepth,
  melanges,
  mode,
}: {
  membres: { aptitude?: string }[] | undefined;
  dp: Partial<Diver> | null | undefined;
  sessionMax?: number;
  siteMax?: number;
  aptitudeMaxDepth: (aptitude: string) => number;
  getPalType: (membres: { aptitude?: string }[], mode?: string | null) => PalType;
  getDpMaxDepth: (palType: PalType, dp: Partial<Diver> | null | undefined) => number;
  melanges?: string[];
  mode?: string | null;
}): number {
  const list = (membres || []).flatMap((m) => (m.aptitude ? [{ aptitude: m.aptitude }] : []));
  const trimix = (melanges || []).includes('Tx');
  const plongeurs = list.filter((m) => m.aptitude !== 'GP' && !/^E[1-4]$/.test(m.aptitude));
  const aptLimit =
    !trimix && plongeurs.length > 0 ? Math.min(...plongeurs.map((m) => aptitudeMaxDepth(m.aptitude))) : Infinity;
  const encadre = list.length !== plongeurs.length;
  const gasLimit = trimix ? (encadre ? 80 : 120) : 60;
  const palType = getPalType(list, mode);
  const dpLimit = getDpMaxDepth(palType, dp) || Infinity;
  const session = finiteOr(sessionMax, Infinity);
  const site = finiteOr(siteMax, Infinity);
  return Math.min(aptLimit, gasLimit, session, dpLimit, site);
}

/**
 * Borne une profondeur prévue contre le plafond effectif.
 * Si profMax dépasse le plafond, on rabote ; sinon on garde la valeur.
 */
export function clampProfMax(profMax: number, hardLimit: number) {
  if (!Number.isFinite(hardLimit)) return profMax;
  return profMax > hardLimit ? hardLimit : profMax;
}
