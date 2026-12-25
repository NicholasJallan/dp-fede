// DP Assistant — Étape 4 : suivi des palanquées et fiche de sécurité (Art. A322-72).
//
// À l'écran : une carte « cadran » par palanquée (ENTRÉE / SORTIE,
// chronomètre, pressions de sortie). Le tableau complet de la fiche reste
// disponible (repliable) et est toujours imprimé (A4, noir et blanc).

import { errorMessage } from '../api/errors.ts';
import type { Abandons, Answers, Diver, Palanquee, Realise, RenderState } from '../domain/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/auth-context.tsx';
import { useToasts } from '../components/toast.tsx';
import { Alert, CdsLink } from '../components/components.tsx';
import { ConfirmDialog } from '../components/dialog.tsx';
import { Icon } from '../components/icons.tsx';
import { activeMembers, initialPaliers, isBassinDerogation, memberKey, minDtr } from '../domain/index.ts';
import { api } from '../api/api.ts';
import { exitProgress } from '../app/derive.ts';
import { useWakeLock } from '../app/hooks/use-wake-lock.ts';
import { AbandonDialog } from './fiche/abandon-dialog.tsx';
import { useAbandons } from './fiche/use-abandons.ts';
import { Cadran, ExecSummary } from './fiche/execution-board.tsx';
import { FinDialog } from './fiche/fin-dialog.tsx';
import type { FinInfo } from './fiche/fin-dialog.tsx';
import type { FinForm } from './fiche/fin-rules.ts';
import { FicheDocument } from './fiche/fiche-document.tsx';
import { addMinutes, diffMinutes, nowHHMM } from './fiche/time.ts';

// Entrée / sortie des palanquées. Logique de fin conservée : heure de fin =
// heure d'entrée + durée saisie ; pression par défaut 50 bar matérialisée
// pour chaque membre (présente dans le PDF même sans saisie).
interface ScreenFicheProps {
  answers: Answers;
  palanquees: Palanquee[];
  divers: Diver[];
  setAnswer: (id: string, value: unknown) => void;
  pressions: Record<string, string>;
  setPressions: Dispatch<SetStateAction<Record<string, string>>>;
  realises: Record<string, Realise>;
  setRealises: Dispatch<SetStateAction<Record<string, Realise>>>;
  heuresDebut: Record<string, string>;
  setHeuresDebut: Dispatch<SetStateAction<Record<string, string>>>;
  departs: Record<string, number>;
  setDeparts: Dispatch<SetStateAction<Record<string, number>>>;
  heuresFin: Record<string, string>;
  setHeuresFin: Dispatch<SetStateAction<Record<string, string>>>;
  abandons: Abandons;
  setAbandons: Dispatch<SetStateAction<Abandons>>;
  diveId: string | null;
  /** Check-list, jointe à l'état envoyé avant le PDF. */
  renderState: RenderState;
}

function useDiveTracking({
  answers,
  palanquees,
  heuresDebut,
  setHeuresDebut,
  setDeparts,
  setHeuresFin,
  realises,
  setRealises,
  setPressions,
  abandons,
}: ScreenFicheProps) {
  const [fin, setFin] = useState<FinInfo | null>(null);
  const [finForm, setFinForm] = useState<FinForm>({
    duree: '',
    profMax: '',
    dtr: '',
    commentaire: '',
    ...initialPaliers(null),
  });
  const [confirmDepart, setConfirmDepart] = useState<string | null>(null);

  // Heure d'entrée « HH:MM » (fiche) + instant exact (chronomètre à zéro).
  const markStart = (palId: string) => {
    const at = new Date();
    setHeuresDebut((prev) => ({ ...prev, [palId]: nowHHMM(at) }));
    setDeparts((prev) => ({ ...prev, [palId]: at.getTime() }));
  };
  const start = (palId: string) => {
    // Premier départ : confirmation (verrouille définitivement la préparation).
    if (Object.keys(heuresDebut).length === 0) setConfirmDepart(palId);
    else markStart(palId);
  };
  const confirmStart = () => {
    if (!confirmDepart) return;
    markStart(confirmDepart);
    setConfirmDepart(null);
  };

  const openFin = (pal: Palanquee) => {
    const endTime = nowHHMM();
    const debut = heuresDebut[pal.id];
    const elapsed = debut ? diffMinutes(debut, endTime) : null;
    // DTR prévue (minimum 1 min / 10 m si non saisie) ; bornée à la durée réelle.
    const dtrPrevue = pal.dtr ?? (pal.profMax > 0 ? minDtr(pal.profMax) : null);
    const dtr = dtrPrevue !== null && elapsed !== null && dtrPrevue > elapsed ? elapsed : dtrPrevue;
    const previous = realises[pal.id];
    setFinForm({
      duree: elapsed !== null ? String(elapsed) : '',
      profMax: String(pal.profMax || ''),
      dtr: dtr === null ? '' : String(dtr),
      commentaire: previous?.commentaire || '',
      // Paliers et palier de confort : stockés dans render_state.realises (fiche + PDF).
      ...initialPaliers(previous),
    });
    const siteProfMax = answers.site_prof_max ? parseInt(String(answers.site_prof_max), 10) : null;
    setFin({ palId: pal.id, endTime, elapsed, debut, siteProfMax });
  };

  const confirmFin = () => {
    if (!fin) return;
    const duree = parseInt(finForm.duree, 10);
    const endTime = fin.debut && isFinite(duree) ? addMinutes(fin.debut, duree) : fin.endTime;
    setHeuresFin((prev) => ({ ...prev, [fin.palId]: endTime }));
    setRealises((prev) => ({ ...prev, [fin.palId]: { ...finForm } }));
    const pal = palanquees.find((p) => p.id === fin.palId);
    if (pal) {
      setPressions((prev) => {
        const next = { ...prev };
        activeMembers(pal, abandons).forEach((m) => {
          if (next[memberKey(pal, m)] === undefined) next[memberKey(pal, m)] = '50';
        });
        return next;
      });
    }
    setFin(null);
  };

  return {
    fin,
    setFin,
    finForm,
    setFinForm,
    confirmDepart,
    setConfirmDepart,
    start,
    confirmStart,
    openFin,
    confirmFin,
  };
}

// PDF serveur (mPDF) après envoi de l'état courant ; repli impression navigateur.
function usePdfDownload({
  diveId,
  answers,
  palanquees,
  renderState,
  pressions,
  realises,
  heuresDebut,
  departs,
  heuresFin,
  abandons,
}: ScreenFicheProps) {
  const { showToast } = useToasts();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (!diveId) {
      window.print();
      return;
    }
    setBusy(true);
    try {
      await api.dives.pushNow(diveId, {
        answers,
        palanquees,
        render_state: { ...(renderState || {}), pressions, realises, heuresDebut, departs, heuresFin, abandons },
      });
      const blob = await api.pdf.blob(diveId, 'fiche');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fiche-securite-${(answers.date || '').slice(0, 10)}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (err) {
      showToast({
        tone: 'warn',
        title: 'PDF serveur indisponible',
        body: `${errorMessage(err)}\nImpression navigateur à la place.`,
      });
      window.print();
    } finally {
      setBusy(false);
    }
  };
  return { busy, download };
}

const NO_PRESSURES = {};

// Gestionnaires d'identité stable pour les cartes (memo) : ils lisent toujours
// la dernière version du suivi.
function useCardHandlers(
  track: ReturnType<typeof useDiveTracking>,
  setPressions: Dispatch<SetStateAction<Record<string, string>>>,
) {
  const latest = useRef(track);
  useLayoutEffect(() => {
    latest.current = track;
  });
  return {
    onStart: useCallback((palId: string) => latest.current.start(palId), []),
    onEnd: useCallback((pal: Palanquee) => latest.current.openFin(pal), []),
    onPressure: useCallback(
      (key: string, v: string) => setPressions((prev) => ({ ...prev, [key]: v })),
      [setPressions],
    ),
  };
}

function ScreenFiche(props: ScreenFicheProps) {
  const { answers, palanquees, divers, setAnswer, pressions, setPressions, realises } = props;
  const { heuresDebut, departs, heuresFin, abandons } = props;
  const { user } = useAuth();
  const diversById = useMemo(() => Object.fromEntries(divers.map((d) => [d.id, d])), [divers]);
  const [obs, setObs] = useState(answers.fiche_observations || '');
  const [showDoc, setShowDoc] = useState(false);
  const track = useDiveTracking(props);
  const pdf = usePdfDownload(props);
  const handlers = useCardHandlers(track, setPressions);
  const exit = exitProgress(palanquees, heuresDebut, heuresFin, abandons);
  const started = Object.keys(heuresDebut).length > 0;
  const renounce = useAbandons(props);
  useWakeLock(started && exit.out < exit.total);

  useEffect(() => {
    if (setAnswer) setAnswer('fiche_observations', obs);
  }, [obs]); // eslint-disable-line react-hooks/exhaustive-deps

  const finPal = track.fin ? palanquees.find((p) => p.id === track.fin?.palId) : null;
  const palLabel = (pal: Palanquee) => `P${palanquees.indexOf(pal) + 1} ${pal.nom || ''}`.trim();
  const bassin = isBassinDerogation(answers, Math.max(0, ...palanquees.map((p) => Number(p.profMax) || 0)));

  return (
    <div className={`fiche-screen ${started ? 'is-live' : ''}`}>
      <div className="page-head">
        <p className="step-tag">
          <span className="num">4</span>Suivi des palanquées
        </p>
        <h1>
          Fiche de sécurité <CdsLink art="A322-72" />
        </h1>
        <p>
          Appuyez sur ENTRÉE à la mise à l'eau et sur SORTIE au retour de chaque palanquée. Un plongeur ou une palanquée
          qui renonce après le premier départ se note avec « N'a pas plongé ». La fiche est à conserver un an.
        </p>
        <div className="page-head-actions no-print">
          <button type="button" className="btn" title="Télécharger le PDF" onClick={pdf.download} disabled={pdf.busy}>
            <Icon.Download />
            <span className="label">{pdf.busy ? 'Génération du PDF…' : 'Télécharger le PDF'}</span>
          </button>
          <button type="button" className="btn ghost" title="Imprimer" onClick={() => window.print()}>
            <Icon.Print />
            <span className="label">Imprimer</span>
          </button>
        </div>
        <ExecSummary exit={exit} />
      </div>

      {bassin && (
        <Alert tone="info" title="Piscine ou fosse de 6 m au plus">
          La fiche de sécurité n'est pas obligatoire et un DP E1 suffit <CdsLink art="A322-98" compact />. Vous pouvez
          la compléter comme trace volontaire.
        </Alert>
      )}

      <section className="exec-board" aria-label="Suivi des palanquées">
        {palanquees.length === 0 && (
          <div className="empty-state">
            <b>Aucune palanquée</b>
            <span>La préparation ne contient pas de palanquée à suivre.</span>
          </div>
        )}
        <div className="cadran-list">
          {palanquees.map((p, i) => (
            <Cadran
              key={p.id}
              pal={p}
              index={i}
              diversById={diversById}
              debut={heuresDebut[p.id]}
              departAt={departs[p.id]}
              fin={heuresFin[p.id]}
              real={realises[p.id]}
              pressions={heuresFin[p.id] ? pressions : NO_PRESSURES}
              abandons={abandons}
              alert={renounce.alerts[p.id]}
              started={started}
              onAbandon={renounce.open}
              {...handlers}
            />
          ))}
        </div>
        <div className="field exec-notes">
          <label htmlFor="fiche-obs">Observations générales</label>
          <textarea
            id="fiche-obs"
            className="textarea"
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            placeholder={`${answers.shot_line ? 'Shot-line installée. ' : ''}Conditions particulières, incidents, points d'attention`}
          />
        </div>
      </section>

      <div className="fiche-toggle no-print">
        <button
          type="button"
          className="btn"
          aria-expanded={showDoc}
          aria-controls="fiche-doc"
          onClick={() => setShowDoc((v) => !v)}
        >
          <Icon.ChevronDown />
          {showDoc ? 'Masquer la fiche complète' : 'Afficher la fiche complète (A4)'}
        </button>
      </div>
      <div id="fiche-doc" className={`fiche-wrap ${showDoc ? '' : 'is-collapsed'}`}>
        <FicheDocument
          answers={answers}
          palanquees={palanquees}
          diversById={diversById}
          user={user}
          heuresDebut={heuresDebut}
          heuresFin={heuresFin}
          realises={realises}
          pressions={pressions}
          abandons={abandons}
          observations={obs}
        />
      </div>

      {track.fin && finPal && (
        <FinDialog
          palLabel={palLabel(finPal)}
          fin={track.fin}
          form={track.finForm}
          setForm={track.setFinForm}
          noDeco={!!finPal.no_deco}
          onCancel={() => track.setFin(null)}
          onConfirm={track.confirmFin}
        />
      )}

      {renounce.pal && (
        <AbandonDialog
          key={renounce.pal.id}
          pal={renounce.pal}
          palLabel={palLabel(renounce.pal)}
          diversById={diversById}
          abandons={abandons}
          stage={renounce.stage}
          remainingErrors={renounce.remainingErrors}
          onCancel={renounce.close}
          onConfirm={renounce.confirm}
        />
      )}

      {track.confirmDepart && (
        <ConfirmDialog
          title="Première mise à l'eau"
          icon="warn"
          tone="warn"
          confirmLabel="Confirmer l'entrée"
          onCancel={() => track.setConfirmDepart(null)}
          onConfirm={track.confirmStart}
        >
          <p>
            Dès la première palanquée à l'eau,{' '}
            <b>le profil, les palanquées et la check-list sont définitivement verrouillés.</b>
          </p>
          <p>Confirmez que la préparation est complète et validée.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export { ScreenFiche };
