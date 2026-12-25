// DP Assistant — Juridiction réglementaire d'une plongée.
//
// 'FR' : Code du sport ; 'PF' : Polynésie française (loi du pays
// n° 2017-44, arrêté n° 199 CM). La réglementation applicable est celle du
// LIEU : le pays du site prime, la juridiction du club ne sert que de repli
// quand ce pays est inconnu (site saisi hors ligne, ancien site).
// Portage PHP : backend/lib/Jurisdiction.php, cas communs dans
// tests/fixtures/jurisdiction.json.

import type { Jurisdiction } from './types.ts';

export const JURISDICTIONS = Object.freeze(['FR', 'PF'] as const);
export const DEFAULT_JURISDICTION: Jurisdiction = 'FR';

// Codes pays (ISO 3166 alpha-2 et alpha-3) de la Polynésie française.
const PF_COUNTRY_CODES = Object.freeze(['PF', 'PYF']);

/** @param {unknown} value */
const upperTrimmed = (value: unknown) => (typeof value === 'string' ? value.trim().toUpperCase() : '');

export function normalizeJurisdiction(value: unknown): Jurisdiction | null {
  const v = upperTrimmed(value);
  return v === 'FR' || v === 'PF' ? v : null;
}

/** Juridiction d'un pays de site ; null si le pays est inconnu. */
export function jurisdictionForCountry(paysCode: string | null | undefined): Jurisdiction | null {
  const code = upperTrimmed(paysCode);
  if (!code) return null;
  return PF_COUNTRY_CODES.includes(code) ? 'PF' : 'FR';
}

export function resolveJurisdiction(paysCode: string | null | undefined, clubJurisdiction: unknown): Jurisdiction {
  return jurisdictionForCountry(paysCode) ?? normalizeJurisdiction(clubJurisdiction) ?? DEFAULT_JURISDICTION;
}

/**
 * Juridiction d'une plongée côté interface : pays du site recopié dans
 * `answers.site_pays_code`, sinon juridiction du club (le serveur la recalcule
 * depuis le site enregistré, DiveService::diveJurisdiction).
 */
export function diveJurisdiction(
  answers: { site_pays_code?: string | null } | null | undefined,
  clubJurisdiction: unknown,
): Jurisdiction {
  return resolveJurisdiction(answers?.site_pays_code, clubJurisdiction);
}
