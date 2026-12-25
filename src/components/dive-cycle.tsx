// DP Assistant — Cycle de vie d'une plongée (préparée → … → déposée sur Drive).

import type { Dive } from '../domain/types.ts';
import React from 'react';
import { StatusIcon } from './icons.tsx';
import { diveCycle } from '../club/drive-state.ts';

const STATE_LABEL = { done: 'fait', current: 'en cours', todo: 'à venir' };

interface DiveCycleProps {
  dive: Partial<Dive>;
  hasDrive: boolean;
}

export function DiveCycle({ dive, hasDrive }: DiveCycleProps) {
  return (
    <ol className="dive-cycle" aria-label="Avancement de la fiche">
      {diveCycle(dive, hasDrive).map((s) => (
        <li key={s.id} className={`is-${s.state}`}>
          {s.state === 'done' ? <StatusIcon tone="ok" /> : <span className="dot" aria-hidden="true" />}
          {s.label}
          <span className="sr-only"> ({STATE_LABEL[s.state]})</span>
        </li>
      ))}
    </ol>
  );
}
