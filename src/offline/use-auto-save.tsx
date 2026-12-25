// DP Assistant — Hook useAutoSave : debounce + flush vers api.dives.update
//
// Usage :
//   const flushSave = useAutoSave({
//     diveId, user, plongeeFigee,
//     answers, palanquees, checked, comments,
//     pressions, realises, heuresDebut, departs, heuresFin, abandons,
//   });
//   // flushSave(diveId) force un envoi immédiat (avant unmount / navigation).
//
// Plongée figée (plongeeFigee : archivée ou en cours d'archivage) : plus
// aucun envoi, ni différé ni immédiat — le serveur refuse un render_state
// modifié sur une fiche archivée (422 ARCHIVED_IMMUTABLE) ; l'archivage
// envoie lui-même l'état final. Décisions : ./auto-save-policy.ts (testées).
//
// Garde-fou anti-écrasement : le premier état observé pour une plongée
// (celui issu du chargement) sert de référence et n'est JAMAIS renvoyé.
// Seule une modification réelle de l'utilisateur déclenche un envoi. Sans
// ça, une plongée chargée vide (ex. hors-ligne) écrasait la version serveur.

import type { User } from '../api/types.ts';
import type { DiveState, SavedState } from './auto-save-policy.ts';
import { useEffect, useRef, useCallback } from 'react';
import { api } from '../api/api.ts';
import { reportSave } from './save-state.ts';
import { autoSaveAction, flushAction, buildAutoSavePatch } from './auto-save-policy.ts';

const RETRY_MS = 5000;

/** Envoi immédiat de la plongée ouverte (ou de `diveId`). */
export type FlushSave = (diveId?: string | null) => Promise<void>;

interface AutoSaveState extends DiveState {
  diveId: string | null;
  user: User | null | undefined;
  plongeeFigee: boolean;
}

function serialize(s: DiveState) {
  return JSON.stringify(s);
}

export function useAutoSave(state: AutoSaveState) {
  const {
    diveId,
    user,
    plongeeFigee,
    answers,
    palanquees,
    checked,
    comments,
    pressions,
    realises,
    heuresDebut,
    departs,
    heuresFin,
    abandons,
  } = state;

  // Snapshot ref — mise à jour inline (PAS dans un useEffect) pour que
  // flushSave lise toujours l'état courant même si l'utilisateur quitte
  // la fiche juste après un setState.
  const current: DiveState = {
    answers,
    palanquees,
    checked,
    comments,
    pressions,
    realises,
    heuresDebut,
    departs,
    heuresFin,
    abandons,
  };
  const stateRef = useRef(current);
  stateRef.current = current;

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Lu par flushSave au moment de l'appel (pas de fermeture périmée).
  const figeeRef = useRef(plongeeFigee);
  figeeRef.current = plongeeFigee;
  // { diveId, json } du dernier état connu côté stockage (chargé ou envoyé).
  const savedRef = useRef<SavedState>({ diveId: null, json: null });

  // Échec : l'état n'est PAS tenu pour enregistré, l'utilisateur est prévenu
  // (SaveFailureBanner) et l'essai reprend avec l'état du moment.
  const send = useCallback(async (id: string, s: DiveState, json: string) => {
    savedRef.current = { diveId: id, json };
    try {
      await api.dives.update(id, buildAutoSavePatch(s));
      reportSave(true);
    } catch (err) {
      reportSave(false, err);
      if (savedRef.current.diveId !== id) return;
      savedRef.current = { diveId: id, json: null };
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (savedRef.current.diveId === id && !figeeRef.current) {
          send(id, stateRef.current, serialize(stateRef.current));
        }
      }, RETRY_MS);
    }
  }, []);

  // Version de l'autre appareil adoptée : l'état rechargé devient la référence.
  useEffect(() => {
    const onReplaced = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      savedRef.current = { diveId: null, json: null };
    };
    window.addEventListener('dp:diveReplaced', onReplaced);
    return () => window.removeEventListener('dp:diveReplaced', onReplaced);
  }, []);

  // Debounce 500 ms vers le serveur.
  useEffect(() => {
    const json = serialize(stateRef.current);
    const action = autoSaveAction({ user, diveId, plongeeFigee, saved: savedRef.current, json });
    if (action === 'baseline') {
      // Premier rendu de cette plongée : état de référence, pas d'envoi.
      savedRef.current = { diveId, json };
      return;
    }
    if (action !== 'send' || !diveId) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => send(diveId, stateRef.current, json), 500);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [
    answers,
    palanquees,
    checked,
    comments,
    pressions,
    realises,
    heuresDebut,
    departs,
    heuresFin,
    abandons,
    diveId,
    user,
    plongeeFigee,
    send,
  ]);

  // Flush immédiat — appelé avant unmount / navigation entre plongées.
  // N'envoie rien si l'état n'a pas changé depuis le chargement, ni pour une
  // plongée figée.
  const flushSave = useCallback(
    (forcedDiveId?: string | null): Promise<void> => {
      const id = forcedDiveId || diveId;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const json = serialize(stateRef.current);
      if (
        flushAction({ diveId: id, plongeeFigee: figeeRef.current, saved: savedRef.current, json }) !== 'send' ||
        !id
      ) {
        return Promise.resolve();
      }
      return send(id, stateRef.current, json);
    },
    [diveId, send],
  );

  return flushSave;
}
