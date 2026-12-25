// DP Assistant — Cycle de vie d'une plongée (préparée → … → déposée sur Drive).

import React from 'react';
import { StatusIcon } from './icons.jsx';
import { diveCycle } from '../club/drive-state.js';

const STATE_LABEL = { done: 'fait', current: 'en cours', todo: 'à venir' };

export function DiveCycle({ dive, hasDrive }) {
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
