// Plongées du club courant, réparties par statut.

import type { Dive } from '../../domain/types.ts';
import { errorMessage } from '../../api/errors.ts';
import { useState, useCallback, useRef } from 'react';
import { api } from '../../api/api.ts';

export const diveKey = (d: Dive) => d.client_uuid || d.id;

type DivesByStatus = Record<'inProgress' | 'prepared' | 'archived', Dive[]>;

// Répartition des plongées par statut, triées pour le terrain.
export function splitDives(dives: Dive[] | null): DivesByStatus {
  if (!dives) return { inProgress: [], prepared: [], archived: [] };
  const by = (k: 'started_at' | 'date_plongee') => (a: Dive, b: Dive) => (a[k] || '').localeCompare(b[k] || '');
  return {
    inProgress: dives.filter((d) => d.status === 'in_progress').sort((a, b) => by('started_at')(b, a)),
    prepared: dives
      .filter((d) => d.status === 'prepared')
      .sort((a, b) => {
        const cmp = (a.planned_at || a.date_plongee || '').localeCompare(b.planned_at || b.date_plongee || '');
        return cmp !== 0 ? cmp : (a.dp_nom || '').localeCompare(b.dp_nom || '');
      }),
    archived: dives.filter((d) => !d.status || d.status === 'archived').sort((a, b) => by('date_plongee')(b, a)),
  };
}

// Un rafraîchissement raté (dp:syncDone, réseau) garde la liste affichée ;
// seule la réponse du dernier appel est retenue (appels concurrents).
export function useDives() {
  const [dives, setDives] = useState<Dive[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const lastCall = useRef(0);
  const loadDives = useCallback(async () => {
    const call = ++lastCall.current;
    try {
      const rows = await api.dives.list();
      if (call !== lastCall.current) return;
      setDives(rows);
      setLoadError('');
    } catch (err) {
      if (call !== lastCall.current) return;
      setDives((prev) => prev ?? []);
      setLoadError(errorMessage(err));
    }
  }, []);
  return { dives, loadError, loadDives };
}
