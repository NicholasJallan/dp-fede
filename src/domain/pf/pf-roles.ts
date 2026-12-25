// DP Assistant — Rôles d'une palanquée au sens de l'arrêté n° 199 CM
// (aptitudes PE/PA, fonctions ENS/GP/DP), partagés par pf-rules.ts et
// pf-gas-rules.ts.

import type { Aptitude } from '../types.ts';
import type { PfProfile } from './pf-profile.ts';

type Role = Aptitude | null | undefined;

export const DP_RANK: readonly string[] = Object.freeze(['DP-40', 'DP-60', 'DP-70', 'DP-100', 'DP-120']);

/** Niveau d'un code « XX-nn » (ENS-06 → 6, GP-50 → 50, PE-20 → 20) ; 0 sinon. */
export const level = (code: Role, prefix: string) =>
  typeof code === 'string' && code.startsWith(`${prefix}-`) ? Number(code.slice(prefix.length + 1)) : 0;
export const ensLevel = (role: Role) => level(role, 'ENS');
export const gpLevel = (role: Role) => level(role, 'GP');
export const airLevel = (role: Role) => level(role, 'PE') || level(role, 'PA');
export const isEncadrantRole = (role: Role) => ensLevel(role) > 0 || gpLevel(role) > 0;
export const isNovice = (role: Role) => role === 'Baptême' || role === 'Débutant';

/** Le profil porte une fonction DP au moins égale à `required`. */
export const hasDp = (profile: PfProfile | null | undefined, required: string) =>
  !!profile && profile.fonctions.some((f) => DP_RANK.indexOf(f) >= DP_RANK.indexOf(required));

/** Le profil porte toutes les aptitudes et tous les mélanges demandés. */
export const hasAll = (profile: PfProfile | null | undefined, aptitudes: string[] = [], gaz: string[] = []) =>
  !!profile && aptitudes.every((a) => profile.aptitudes.includes(a)) && gaz.every((g) => profile.gaz.includes(g));

/** Membre au rôle le plus élevé (le premier en cas d'égalité). */
export const best = <T extends { aptitude: Aptitude }>(membres: T[], levelOf: (role: Role) => number) =>
  membres.reduce<T | null>((acc, m) => (!acc || levelOf(m.aptitude) > levelOf(acc.aptitude) ? m : acc), null);
