// Re-bornage des profondeurs et mélanges quand le DP ou le site changent.

import type { DiveRules } from '../../domain/rules-for.ts';
import type { Diver, Palanquee } from '../../domain/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect } from 'react';
import { minDtr, withDecoO2 } from '../../domain/index.ts';
import { clampPalMelanges } from '../../app/dp-guards.ts';
import { hardLimitFor, withDtrFor } from './pal-limits.ts';

// Re-bornages automatiques quand le DP ou le site changent.
export function useAutoClamp({
  setPalanquees,
  allowedMelangeValues,
  dpDiver,
  siteMax,
  rules,
}: {
  setPalanquees: Dispatch<SetStateAction<Palanquee[]>>;
  allowedMelangeValues: Set<string>;
  dpDiver: Diver | null | undefined;
  siteMax: number;
  rules: DiveRules;
}) {
  // DP introuvable : getAvailableMelanges(null) ne permettrait que l'air.
  useEffect(() => {
    setPalanquees((prev) => clampPalMelanges(prev, allowedMelangeValues, !!dpDiver));
  }, [allowedMelangeValues]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPalanquees((prev) =>
      prev.map((p) => {
        const hardLimit = hardLimitFor(rules, p, p.membres || [], dpDiver, siteMax);
        return !Number.isFinite(hardLimit) || p.profMax <= hardLimit ? p : withDtrFor(p, { ...p, profMax: hardLimit });
      }),
    );
  }, [dpDiver, siteMax, rules]); // eslint-disable-line react-hooks/exhaustive-deps

  // Palanquées saisies avec une version antérieure : DTR minimum proposée et
  // O₂ du gaz de déco sorti du champ « gaz fond ».
  useEffect(() => {
    const upgrade = (p: Palanquee) => {
      const next = withDecoO2(p);
      return next.dtr == null && next.profMax > 0 ? { ...next, dtr: minDtr(next.profMax) } : next;
    };
    setPalanquees((prev) => (prev.some((p) => upgrade(p) !== p) ? prev.map(upgrade) : prev));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
