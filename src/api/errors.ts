// DP Assistant — Lecture d'une erreur attrapée (type `unknown`).

import type { ApiError } from './types.ts';

/** Vue « erreur d'API » d'une valeur attrapée : statut et code s'ils existent. */
export function asApiError(err: unknown): Partial<ApiError> {
  return typeof err === 'object' && err !== null ? err : {};
}

/** Message lisible d'une valeur attrapée. */
export function errorMessage(err: unknown): string {
  return asApiError(err).message || String(err);
}
