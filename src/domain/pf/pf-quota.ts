// DP Assistant — Polynésie française : nombre et durée quotidienne des
// plongées (arrêté n° 199 CM, art. 5). Avertissements seulement : les
// plongées d'un même plongeur peuvent avoir lieu dans un autre club ou sur un
// appareil hors ligne. Charge du jour côté serveur : backend/lib/DiveDayLoad.php
// (GET /api/dives/day-load), cas communs dans tests/fixtures/daily-quota.json.

import { activeMembers } from '../abandons.ts';
import type { Dive, Issue, Palanquee, RenderState } from '../types.ts';

const PLONGEES_MAX = 3; // air ou nitrox, espace au-delà de 9 m
const ESPACE_MIN = 9;
const TRIMIX_PROFOND = 70; // au-delà : une plongée trimix par jour
const TRIMIX_MAX = 2; // jusqu'à 70 m
const TRIMIX_CUMUL_MAX = 100; // profondeur équivalente cumulée
const DUREE_MAX = 360; // 6 h, décompression comprise

export type LoadEntry = { diveId: string; diverId: string; profMax: number; duree: number; trimix: boolean };

/** Plongée du jour d'un plongeur. */
type DayDive = Omit<LoadEntry, 'diveId' | 'diverId'>;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function parseState(state: unknown): RenderState {
  if (typeof state !== 'string') return state && typeof state === 'object' ? state : {};
  try {
    return JSON.parse(state) || {};
  } catch {
    return {};
  }
}

/**
 * Charge d'une plongée : une entrée par plongeur (hors baptême et plongeurs qui
 * n'ont pas plongé) et par palanquée, valeurs réalisées sinon prévues.
 * @param dive { id, palanquees, render_state }
 */
export function diveLoadEntries(dive: Partial<Dive> | null | undefined): LoadEntry[] {
  if (!dive || !Array.isArray(dive.palanquees)) return [];
  const { realises = {}, abandons } = parseState(dive.render_state);
  return dive.palanquees.flatMap((p: Partial<Palanquee>) => {
    const real = realises[p.id || ''] || {};
    const profMax = num(real.profMax ?? p.profMax);
    const duree = num(real.duree ?? p.duree);
    const trimix = (p.melanges || []).includes('Tx');
    return activeMembers(p, abandons)
      .filter((m) => m.diverId && !m._bapteme && m.aptitude !== 'Baptême')
      .map((m) => ({ diveId: String(dive.id), diverId: String(m.diverId), profMax, duree, trimix }));
  });
}

/** Plongées d'un plongeur : une par diveId (profondeur max, durées additionnées). */
function plongeesParPlongeur(entries: LoadEntry[]) {
  const byDiver = new Map<string, Map<string, DayDive>>();
  for (const e of entries) {
    const dives = byDiver.get(e.diverId) || new Map<string, DayDive>();
    const prev = dives.get(e.diveId);
    dives.set(
      e.diveId,
      prev
        ? { profMax: Math.max(prev.profMax, e.profMax), duree: prev.duree + e.duree, trimix: prev.trimix || e.trimix }
        : { profMax: e.profMax, duree: e.duree, trimix: e.trimix },
    );
    byDiver.set(e.diverId, dives);
  }
  return byDiver;
}

/**
 * Avertissements de l'art. 5 pour les plongeurs de la plongée courante.
 * @param otherEntries entrées des autres plongées du même jour
 */
export function pfDailyQuotaIssues(currentDive: Partial<Dive> | null | undefined, otherEntries: LoadEntry[]) {
  const current = diveLoadEntries(currentDive);
  const currentId = String(currentDive?.id ?? '');
  const others = (otherEntries || []).filter((e) => String(e.diveId) !== currentId);
  const byDiver = plongeesParPlongeur([...current, ...others]);
  const issues: Issue[] = [];
  const add = (code: string, diverId: string, text: string) =>
    issues.push({ tone: 'warn', code, text, ref: 'art. 5', ids: [diverId] });

  for (const diverId of new Set(current.map((e) => e.diverId))) {
    const dives = [...(byDiver.get(diverId)?.values() || [])];
    const air = dives.filter((d) => !d.trimix && d.profMax > ESPACE_MIN);
    if (air.length > PLONGEES_MAX) {
      add(
        'PF_QUOTA_PLONGEES',
        diverId,
        `${air.length} plongées au-delà de 9 m dans la journée (3 au plus à l'air ou au nitrox).`,
      );
    }
    const trimix = dives.filter((d) => d.trimix);
    const profond = trimix.some((d) => d.profMax > TRIMIX_PROFOND);
    const cumul = trimix.reduce((s, d) => s + d.profMax, 0);
    if (profond ? trimix.length > 1 : trimix.length > TRIMIX_MAX || cumul > TRIMIX_CUMUL_MAX) {
      add(
        'PF_QUOTA_TRIMIX',
        diverId,
        profond
          ? 'Trimix au-delà de 70 m : une seule plongée par jour.'
          : `Trimix jusqu'à 70 m : 2 plongées par jour cumulant 100 m au plus (${trimix.length} plongées, ${cumul} m).`,
      );
    }
    const duree = dives.reduce((s, d) => s + d.duree, 0);
    if (duree > DUREE_MAX) {
      add('PF_QUOTA_DUREE', diverId, `${duree} min d'immersion dans la journée (6 h au plus).`);
    }
  }
  return issues;
}
