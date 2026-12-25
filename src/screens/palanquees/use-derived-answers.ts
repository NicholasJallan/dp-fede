// Réponses déduites des palanquées : activité, DP, âge des plongeurs.

import type { DiveRules } from '../../domain/rules-for.ts';
import type { Answers, Diver, DiversById, Palanquee } from '../../domain/types.ts';
import { useEffect } from 'react';
import { ageOn } from './pal-limits.ts';

// Valeurs de `answers` dérivées des palanquées (ne pas re-questionner le DP).
export function useDerivedAnswers({
  palanquees,
  divers,
  diversById,
  answers,
  setAnswer,
  rules,
}: {
  palanquees: Palanquee[];
  divers: Diver[];
  diversById: DiversById;
  answers: Answers;
  setAnswer: (id: string, value: unknown) => void;
  rules: DiveRules;
}) {
  useEffect(() => {
    if (!palanquees.length) {
      setAnswer('activite', 'Exploration');
      return;
    }
    const modes = new Set(palanquees.filter((p) => p.membres.length).map((p) => rules.palMode(p)));
    const hasEns = modes.has('enseignement'),
      hasExp = modes.has('exploration');
    setAnswer('activite', hasEns && hasExp ? 'Mixte' : hasEns ? 'Enseignement' : 'Exploration');
  }, [palanquees]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const hasMinor = palanquees.some((p) =>
      p.membres.some((m) => {
        if (m._bapteme) return false;
        const age = ageOn(diversById[m.diverId || '']?.date_naissance, answers.date);
        return age !== null && age < 18;
      }),
    );
    if (hasMinor && !answers.mineurs) setAnswer('mineurs', true);
  }, [palanquees, divers, answers.date]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!palanquees.length) {
      setAnswer('prof_max', null);
      return;
    }
    const maxDepth = Math.max(...palanquees.map((p) => p.profMax || 0));
    setAnswer('prof_max', maxDepth > 0 ? `${maxDepth} m` : null);
  }, [palanquees]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const all = new Set<string>();
    palanquees.forEach((p) => (p.melanges || []).forEach((m) => all.add(m)));
    setAnswer('air', all.has('Air'));
    setAnswer('nitrox', all.has('Nx ≤ 40%') || all.has('Nx > 40%'));
    setAnswer('nitrox_sup_40', all.has('Nx > 40%'));
    setAnswer('trimix', all.has('Tx'));
  }, [palanquees]); // eslint-disable-line react-hooks/exhaustive-deps
}
