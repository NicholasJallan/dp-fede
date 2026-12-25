// Saisie de « N'a pas plongé » et contrôle de la palanquée restante.

import type { Abandons, Answers, Diver, Palanquee } from '../../domain/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import type { PalStage } from './abandon-dialog.tsx';
import { useMemo, useState } from 'react';
import { computeBlockingPalSummary } from '../../app/derive.ts';
import { useDiveRules } from '../../app/hooks/use-dive-rules.ts';
import { activeMembers, applyAbandons, memberKey } from '../../domain/index.ts';
import { nowHHMM } from './time.ts';

interface AbandonTracking {
  answers: Answers;
  palanquees: Palanquee[];
  divers: Diver[];
  heuresDebut: Record<string, string>;
  heuresFin: Record<string, string>;
  abandons: Abandons;
  setAbandons: Dispatch<SetStateAction<Abandons>>;
}

export function useAbandons(props: AbandonTracking) {
  const { answers, palanquees, divers, heuresDebut, heuresFin, abandons, setAbandons } = props;
  const { rules, ruleAnswers } = useDiveRules(answers);
  const [palId, setPalId] = useState<string | null>(null);
  const pal = palanquees.find((p) => p.id === palId) || null;
  const stage: PalStage = heuresFin[palId || ''] ? 'out' : heuresDebut[palId || ''] ? 'water' : 'surface';

  const errorsOf = (reduced: Palanquee) =>
    computeBlockingPalSummary([reduced], divers, ruleAnswers, rules).flatMap((s) => s.errs.map((e) => e.text));

  /** Palanquées entamées par un renoncement, pas encore sorties, et devenues non conformes. */
  const alerts = useMemo(
    () =>
      Object.fromEntries(
        palanquees
          .filter((p) => !heuresFin[p.id])
          .map((p) => ({ p, membres: activeMembers(p, abandons) }))
          .filter(({ p, membres }) => membres.length > 0 && membres.length < p.membres.length)
          .map(({ p, membres }) => [p.id, errorsOf({ ...p, membres }).length > 0]),
      ),
    [palanquees, divers, ruleAnswers, rules, heuresFin, abandons], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return {
    pal,
    stage,
    alerts,
    open: setPalId,
    close: () => setPalId(null),
    remainingErrors: (selected: ReadonlySet<string>) =>
      pal ? errorsOf({ ...pal, membres: pal.membres.filter((m) => !selected.has(memberKey(pal, m))) }) : [],
    confirm: (selected: ReadonlySet<string>, motif: string) => {
      if (pal) setAbandons((prev) => applyAbandons(prev, pal, selected, { heure: nowHHMM(), motif }));
      setPalId(null);
    },
  };
}
