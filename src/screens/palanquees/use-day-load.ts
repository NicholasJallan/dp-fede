// Charge du jour des plongeurs (Polynésie, arrêté n° 199 CM art. 5).

import type { LoadEntry } from '../../domain/pf/pf-quota.ts';
import { useState, useEffect } from 'react';
import { api } from '../../api/api.ts';
import { useOnline } from '../../offline/use-online.tsx';

// Polynésie, art. 5 : autres plongées du club le même jour (en ligne seulement).
export function useDayLoad(enabled: boolean, date: string | undefined, diveId: string | null) {
  const online = useOnline();
  const [state, setState] = useState<{ entries: LoadEntry[] | null; offline: boolean }>({
    entries: null,
    offline: false,
  });
  const day = typeof date === 'string' ? date.slice(0, 10) : '';
  useEffect(() => {
    if (!enabled || !day) return undefined;
    if (!online) {
      setState({ entries: null, offline: true });
      return undefined;
    }
    let alive = true;
    api.dives
      .dayLoad(day, diveId)
      .then((r) => alive && setState({ entries: r?.entries || [], offline: false }))
      .catch(() => alive && setState({ entries: null, offline: true }));
    return () => {
      alive = false;
    };
  }, [enabled, day, diveId, online]);
  return state;
}
