// DP Assistant — État mémoire de la plongée ouverte (réponses, palanquées,
// check-list, suivi temps réel) et ses mutateurs.

import type { Abandons, Answers, Palanquee, Realise } from '../../domain/types.ts';
import type { DiveContent } from '../dive-content.ts';
import { useState, useCallback, useRef } from 'react';

/** Modale d'étape : infractions bloquantes, ou confirmation avant archivage. */
export type ConfirmModal = false | 'pal_blocking' | 'confirm';

export type DiveSession = ReturnType<typeof useDiveSession>;

export function useDiveSession() {
  const [currentDiveId, setCurrentDiveId] = useState<string | null>(null); // client_uuid de la plongée ouverte
  const [answers, setAnswers] = useState<Answers>({});
  const [palanquees, setPalanquees] = useState<Palanquee[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [pressions, setPressions] = useState<Record<string, string>>({});
  const [realises, setRealises] = useState<Record<string, Realise>>({});
  const [heuresDebut, setHeuresDebut] = useState<Record<string, string>>({});
  // Instant exact (ms) de chaque mise à l'eau : chronomètre à la seconde.
  const [departs, setDeparts] = useState<Record<string, number>>({});
  const [heuresFin, setHeuresFin] = useState<Record<string, string>>({});
  // Plongeurs qui n'ont pas plongé (cf. domain/abandons.ts).
  const [abandons, setAbandons] = useState<Abandons>({});
  const [plongeeFigee, setPlongeeFigee] = useState(false);
  const [confirmModal, setConfirmModal] = useState<ConfirmModal>(false);
  const [archiveDone, setArchiveDone] = useState(false);
  // Nombre de palanquées démarrées connu : sert à détecter le 1er départ
  // (transition prepared → in_progress, cf. useDiveLifecycle).
  const startedCountRef = useRef(0);

  const setAnswer = useCallback((id: string, v: unknown) => setAnswers((prev) => ({ ...prev, [id]: v })), []);
  const updateChecked = useCallback((id: string, v: boolean) => setChecked((prev) => ({ ...prev, [id]: v })), []);
  const updateComment = useCallback((id: string, v: string) => setComments((prev) => ({ ...prev, [id]: v })), []);

  // Vide l'état mémoire (ne modifie pas currentDiveId)
  const resetDiveState = useCallback(() => {
    setAnswers({});
    setPalanquees([]);
    setChecked({});
    setComments({});
    setPressions({});
    setRealises({});
    setHeuresDebut({});
    setDeparts({});
    setHeuresFin({});
    setAbandons({});
    setPlongeeFigee(false);
    setConfirmModal(false);
    setArchiveDone(false);
    startedCountRef.current = 0;
  }, []);

  // Remplace l'état par le contenu d'une plongée chargée (cf. parseDiveContent).
  const applyDive = useCallback((clientUuid: string, content: DiveContent, archived: boolean) => {
    const rs = content.renderState;
    setAnswers(content.answers);
    setPalanquees(content.palanquees);
    setChecked(rs.checked || {});
    setComments(rs.comments || {});
    setPressions(rs.pressions || {});
    setRealises(rs.realises || {});
    setHeuresDebut(rs.heuresDebut || {});
    setDeparts(rs.departs || {});
    setHeuresFin(rs.heuresFin || {});
    setAbandons(rs.abandons || {});
    setPlongeeFigee(archived);
    startedCountRef.current = Object.keys(rs.heuresDebut || {}).length;
    setCurrentDiveId(clientUuid);
    setArchiveDone(false);
    setConfirmModal(false);
  }, []);

  return {
    currentDiveId,
    setCurrentDiveId,
    answers,
    setAnswers,
    setAnswer,
    palanquees,
    setPalanquees,
    checked,
    updateChecked,
    comments,
    updateComment,
    pressions,
    setPressions,
    realises,
    setRealises,
    heuresDebut,
    setHeuresDebut,
    departs,
    setDeparts,
    heuresFin,
    setHeuresFin,
    abandons,
    setAbandons,
    plongeeFigee,
    setPlongeeFigee,
    confirmModal,
    setConfirmModal,
    archiveDone,
    setArchiveDone,
    startedCountRef,
    resetDiveState,
    applyDive,
  };
}
