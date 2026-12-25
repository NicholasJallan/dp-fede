// DP Assistant — Moments à ne jamais perdre : première mise à l'eau
// (prepared → in_progress), chaque ENTRÉE / SORTIE, et mise en arrière-plan de
// l'application. L'état complet est enregistré tout de suite, sans attendre
// l'auto-save différé.

import { useEffect, useRef } from 'react';
import { api } from '../../api/api.js';
import { offlineStore } from '../../offline/offline-store.js';
import { reportSave } from '../../offline/save-state.js';
import { parseDiveContent } from '../dive-content.js';

const RETRY_MS = 5000;

function startDive(id, startedAt) {
  api.dives.update(id, { status: 'in_progress', started_at: startedAt }).then(
    () => reportSave(true),
    (err) => {
      reportSave(false, err);
      setTimeout(() => startDive(id, startedAt), RETRY_MS);
    },
  );
}

export function useDiveLifecycle({ heuresDebut, heuresFin, currentDiveId, startedCountRef }, flushSave) {
  const seenRef = useRef({ diveId: null, marks: 0 });
  useEffect(() => {
    const count = Object.keys(heuresDebut).length;
    const marks = count + Object.keys(heuresFin).length;
    const seen = seenRef.current;
    seenRef.current = { diveId: currentDiveId, marks };
    if (startedCountRef.current === 0 && count > 0 && currentDiveId) {
      startDive(currentDiveId, new Date().toISOString());
    }
    startedCountRef.current = count;
    if (currentDiveId && seen.diveId === currentDiveId && marks !== seen.marks) flushSave(currentDiveId);
  }, [heuresDebut, heuresFin, currentDiveId, startedCountRef, flushSave]);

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
export function useReplacedDive({ currentDiveId, applyDive }) {
  useEffect(() => {
    const onReplaced = async (e) => {
      if (e.detail.client_uuid !== currentDiveId) return;
      const dive = await offlineStore.get('dives', currentDiveId);
      if (dive) applyDive(currentDiveId, parseDiveContent(dive), dive.status === 'archived');
    };
    window.addEventListener('dp:diveReplaced', onReplaced);
    return () => window.removeEventListener('dp:diveReplaced', onReplaced);
  }, [currentDiveId, applyDive]);
}
