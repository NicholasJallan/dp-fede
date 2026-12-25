// DP Assistant — Règles de la plongée ouverte : celles du lieu (pays du site),
// sinon celles du club. Les réponses passées au moteur portent la juridiction
// et le type de structure du club (encadrement rémunéré en Polynésie, LP 5).

import type { Answers, Jurisdiction } from '../../domain/types.ts';
import type { DiveRules } from '../../domain/rules-for.ts';
import { useMemo } from 'react';
import { useClub } from '../../club/club-context.tsx';
import { diveJurisdiction, rulesFor } from '../../domain/index.ts';

const STRUCTURES_LUCRATIVES = ['sca', 'patente'];

interface DiveRulesView {
  jurisdiction: Jurisdiction;
  rules: DiveRules;
  /** Réponses passées au moteur : juridiction et structure du club comprises. */
  ruleAnswers: Answers;
  /** Encadrement rémunéré (structure commerciale ou patenté). */
  lucratif: boolean;
}

export function useDiveRules(answers: Answers): DiveRulesView {
  const { jurisdiction: clubJurisdiction, club } = useClub();
  const structureType = club?.structure_type ?? null;
  const jurisdiction = diveJurisdiction(answers, clubJurisdiction);
  return useMemo(
    () => ({
      jurisdiction,
      rules: rulesFor(jurisdiction),
      ruleAnswers: { ...answers, jurisdiction, structure_type: structureType },
      lucratif: STRUCTURES_LUCRATIVES.includes(structureType || ''),
    }),
    [answers, jurisdiction, structureType],
  );
}
