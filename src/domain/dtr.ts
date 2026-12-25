// DP Assistant — DTR prévue proposée par défaut.
//
// Minimum : 1 min par tranche de 10 m entamée. Le DP peut la relever
// (paliers, remontée lente) ; elle n'est jamais rabaissée sous ce minimum
// lorsque la profondeur change.

/** DTR minimale (min) pour une profondeur prévue. */
export function minDtr(profMax: number | null | undefined): number {
  return Math.ceil((Number(profMax) || 0) / 10);
}

/**
 * DTR prévue après un changement de profondeur : suit le minimum tant que le
 * DP ne l'a pas relevée, sinon conservée et au moins égale au minimum.
 * @param dtr DTR prévue actuelle
 * @param oldProf Profondeur prévue précédente
 * @param newProf Nouvelle profondeur prévue
 */
export function dtrForProf(
  dtr: number | null | undefined,
  oldProf: number | null | undefined,
  newProf: number | null | undefined,
): number {
  const min = minDtr(newProf);
  if (dtr == null || dtr === minDtr(oldProf)) return min;
  return Math.max(dtr, min);
}
