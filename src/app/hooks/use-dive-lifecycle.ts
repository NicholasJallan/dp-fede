// DP Assistant — Moments à ne jamais perdre : première mise à l'eau
// (prepared → in_progress), chaque ENTRÉE / SORTIE / renoncement, et mise en arrière-plan de
// l'application. L'état complet est enregistré tout de suite, sans attendre
// l'auto-save différé.

import type { FlushSave } from '../../offline/use-auto-save.tsx';
import type { DiveSession } from './use-dive-session.ts';
import { useEffect, useRef } from 'react';
import { api } from '../../api/api.ts';
import { offlineStore } from '../../offline/offline-store.ts';
import { reportSave } from '../../offline/save-state.ts';
import { parseDiveContent } from '../dive-content.ts';

const RETRY_MS = 5000;

function startDive(id: string, startedAt: string) {
  api.dives.update(id, { status: 'in_progress', started_at: startedAt }).then(
    () => reportSave(true),
    (err) => {
      reportSave(false, err);
      setTimeout(() => startDive(id, startedAt), RETRY_MS);
    },
  );
}

export function useDiveLifecycle(
  { heuresDebut, heuresFin, abandons, currentDiveId, startedCountRef }: DiveSession,
  flushSave: FlushSave,
) {
  const seenRef = useRef<{ diveId: string | null; marks: string }>({ diveId: null, marks: '' });
  useEffect(() => {
    const count = Object.keys(heuresDebut).length;
    const marks = JSON.stringify([count, Object.keys(heuresFin).length, abandons]);
    const seen = seenRef.current;
    seenRef.current = { diveId: currentDiveId, marks };
    if (startedCountRef.current === 0 && count > 0 && currentDiveId) {
      startDive(currentDiveId, new Date().toISOString());
    }
    startedCountRef.current = count;
    if (currentDiveId && seen.diveId === currentDiveId && marks !== seen.marks) flushSave(currentDiveId);
  }, [heuresDebut, heuresFin, abandons, currentDiveId, startedCountRef, flushSave]);

  // Tablette verrouillée ou application changée : le système peut la fermer.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushSave(currentDiveId);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [currentDiveId, flushSave]);
}

/** Version de l'autre appareil adoptée : la plongée ouverte est rechargée. */
export function useReplacedDive({ currentDiveId, applyDive }: DiveSession) {
  useEffect(() => {
    const onReplaced = async (e: WindowEventMap['dp:diveReplaced']) => {
      if (!currentDiveId || e.detail.client_uuid !== currentDiveId) return;
      const dive = await offlineStore.get('dives', currentDiveId);
      if (dive) applyDive(currentDiveId, parseDiveContent(dive), dive.status === 'archived');
    };
    window.addEventListener('dp:diveReplaced', onReplaced);
    return () => window.removeEventListener('dp:diveReplaced', onReplaced);
  }, [currentDiveId, applyDive]);
}
