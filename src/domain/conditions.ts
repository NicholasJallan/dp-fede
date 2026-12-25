// DP Assistant — Évaluation des conditions `when` des questions et items de check-list.

import type { Answers, Condition } from './types.ts';

export function matchCondition(when: Condition | null | undefined, answers: Answers) {
  if (!when) return true;
  if (typeof when === 'function') return when(answers);
  for (const key in when) {
    const v = when[key];
    if (key === '_custom') continue;
    if (v === true && !answers[key]) return false;
    if (v === false && answers[key]) return false;
    if (typeof v === 'string' && answers[key] !== v) return false;
  }
  return true;
}
