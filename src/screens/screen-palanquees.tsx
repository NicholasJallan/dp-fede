// DP Assistant — Plongeurs & palanquées.
//
// Les règles (validation, rôles proposés, plafond de profondeur, DP,
// mélanges) sont celles de la juridiction de la plongée : rulesFor(…) via
// useDiveRules (Code du sport ou Polynésie française). Ce fichier ne contient
// que l'état de l'écran, les dérivations vers `answers` et les mutations.

import type { Answers, Diver, Palanquee } from '../domain/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import React, { useState, useMemo } from 'react';
import { Alert, diverFullName } from '../components/components.tsx';
import { DiverQuickAdd } from '../components/diver-quick-add.tsx';
import { Icon } from '../components/icons.tsx';
import { useDiveRules } from '../app/hooks/use-dive-rules.ts';
import { pfDailyQuotaIssues } from '../domain/index.ts';
import { PalCard } from './palanquees/pal-card.tsx';
import { DiverPool } from './palanquees/diver-pool.tsx';
import { BirthdateDialog } from './palanquees/birthdate-dialog.tsx';
import { useBirthdatePrompt } from './palanquees/use-birthdate-prompt.ts';
import { dpCheckPf, dpCheck } from './palanquees/dp-check.ts';
import { useAutoClamp } from './palanquees/use-auto-clamp.ts';
import { useDerivedAnswers } from './palanquees/use-derived-answers.ts';
import { usePalanqueeMutations } from './palanquees/use-palanquee-mutations.ts';
import { useDayLoad } from './palanquees/use-day-load.ts';
import { palContextOf, hardLimitFor } from './palanquees/pal-limits.ts';

interface ScreenPalanqueesProps {
  divers: Diver[];
  setDivers: Dispatch<SetStateAction<Diver[]>>;
  palanquees: Palanquee[];
  setPalanquees: Dispatch<SetStateAction<Palanquee[]>>;
  answers: Answers;
  setAnswer: (id: string, value: unknown) => void;
  diveId: string | null;
}

function ScreenPalanquees({
  divers,
  setDivers,
  palanquees,
  setPalanquees,
  answers,
  setAnswer,
  diveId,
}: ScreenPalanqueesProps) {
  const [showQuickDiver, setShowQuickDiver] = useState(false);
  const { rules, ruleAnswers, jurisdiction, lucratif } = useDiveRules(answers);
  const pf = jurisdiction === 'PF';
  const isExplorationOnly = !pf && answers.dp_qual === 'N5';
  const siteMax = answers.site_prof_max ? Number(answers.site_prof_max) : Infinity;

  const diversById = useMemo(() => Object.fromEntries(divers.map((d) => [d.id, d])), [divers]);
  const dpDiver = useMemo(() => divers.find((d) => d.id === answers.dp_id) || null, [divers, answers.dp_id]);
  const melangesCatalog = useMemo(() => rules.availableMelanges(dpDiver), [rules, dpDiver]);
  const allowedMelangeValues = useMemo(
    () => new Set(melangesCatalog.filter((m) => m.allowed).map((m) => m.value)),
    [melangesCatalog],
  );
  const assignedIds = useMemo(
    () => new Set(palanquees.flatMap((p) => p.membres.filter((m) => !m._bapteme).map((m) => m.diverId))),
    [palanquees],
  );
  const dpState = useMemo(
    () => (pf ? dpCheckPf(answers, dpDiver, rules) : dpCheck(answers.dp_qual || '', answers, dpDiver)),
    [pf, rules, answers, dpDiver],
  );

  useAutoClamp({ setPalanquees, allowedMelangeValues, dpDiver, siteMax, rules });
  useDerivedAnswers({ palanquees, divers, diversById, answers, setAnswer, rules });
  const mut = usePalanqueeMutations({
    setPalanquees,
    diversById,
    dpDiver,
    siteMax,
    answers,
    rules,
    defaultMode: isExplorationOnly ? 'exploration' : undefined,
  });
  const birthdate = useBirthdatePrompt({ diversById, setDivers });

  const dayLoad = useDayLoad(pf, answers.date, diveId);
  const quotaIssues = useMemo(
    () => (pf && dayLoad.entries ? pfDailyQuotaIssues({ id: diveId || undefined, palanquees }, dayLoad.entries) : []),
    [pf, dayLoad.entries, diveId, palanquees],
  );

  const blockedCount = palanquees.filter((p) =>
    rules.validatePal(p, diversById, ruleAnswers, dpDiver).some((i) => i.tone === 'err'),
  ).length;

  return (
    <div>
      <div className="page-head">
        <p className="step-tag">
          <span className="num">2</span>Plongeurs et palanquées
        </p>
        <h1>Constituer les palanquées</h1>
        <p>
          Ajoutez les plongeurs depuis l'annuaire. Chaque palanquée est vérifiée en direct selon{' '}
          {pf ? 'la réglementation de la Polynésie française (arrêté n° 199 CM)' : 'le Code du sport'}.
        </p>
      </div>

      <Alert tone={dpState.tone}>{dpState.text}</Alert>
      {pf && !lucratif && (answers.dp_id || answers.dp_qual) && (
        <label className="qualif-toggle">
          <input
            type="checkbox"
            checked={!!(answers.dp_remunere ?? dpDiver?.pf?.patente)}
            onChange={(e) => setAnswer('dp_remunere', e.target.checked)}
          />
          Directeur de plongée rémunéré pour cette plongée (diplôme homologué exigé, LP 18)
        </label>
      )}
      {isExplorationOnly && <Alert tone="info">DP N5 : exploration uniquement, pas d'enseignement.</Alert>}
      {blockedCount > 0 && (
        <Alert
          tone="err"
          title={`${blockedCount} palanquée${blockedCount > 1 ? 's' : ''} bloquée${blockedCount > 1 ? 's' : ''}`}
        >
          Les règles non respectées sont détaillées dans chaque palanquée encadrée en rouge.
        </Alert>
      )}
      {quotaIssues.length > 0 && (
        <Alert tone="warn" title="Quotas journaliers (arrêté n° 199 CM, art. 5)">
          <ul>
            {quotaIssues.map(({ code, text, ids }) => {
              const id = ids?.[0] || '';
              return (
                <li key={`${code}-${id}`}>
                  <b>{diversById[id] ? diverFullName(diversById[id]) : id}</b> : {text}
                </li>
              );
            })}
          </ul>
        </Alert>
      )}
      {pf && dayLoad.offline && <Alert tone="info">Quotas journaliers (art. 5) non vérifiés hors ligne.</Alert>}

      {/* Conteneur de requêtes : annuaire et palanquées côte à côte dès que la
          place le permet (tablette portrait, ou à côté de la synthèse). */}
      <div className="pal-layout">
        <div className="divers-grid">
          <DiverPool
            divers={divers}
            assignedIds={assignedIds}
            palanquees={palanquees}
            onAdd={(palId, diverId) => {
              mut.addToPal(palId, diverId);
              birthdate.promptIfMissing(diverId);
            }}
            onAddNew={(diverId) => {
              mut.addPalWithDiver(diverId);
              birthdate.promptIfMissing(diverId);
            }}
            onCreate={() => setShowQuickDiver(true)}
          />

          <div className="pal-list">
            {palanquees.length === 0 && (
              <div className="empty-state">
                <b>Aucune palanquée</b>
                <span>Ajoutez un plongeur depuis l'annuaire (« Nouvelle palanquée ») ou créez une palanquée vide.</span>
              </div>
            )}
            {palanquees.map((p, idx) => (
              <PalCard
                key={p.id}
                pal={p}
                index={idx}
                ctx={{
                  diversById,
                  issues: rules.validatePal(p, diversById, ruleAnswers, dpDiver),
                  palType: rules.palType(p.membres, pf ? rules.palMode(p) : p.mode),
                  palContext: palContextOf(rules, p),
                  hardLimit: hardLimitFor(rules, p, p.membres || [], dpDiver, siteMax),
                  rules,
                  jurisdiction,
                  lucratif,
                  melangesCatalog,
                  siteShotLine: !!answers.shot_line,
                  actions: {
                    setField: (f, v) => mut.setField(p.id, f, v),
                    setProf: (v) => mut.setProf(p.id, v),
                    setMode: (m) => mut.setMode(p.id, m),
                    toggleMelange: (m) => mut.toggleMelange(p.id, m),
                    toggleNoDeco: () => mut.toggleNoDeco(p.id),
                    setAptitude: (diverId, apt) => mut.setAptitude(p.id, diverId, apt),
                    setRemunere: (diverId, v) => mut.setRemunere(p.id, diverId, v),
                    removeMember: (id) => mut.removeFromPal(p.id, id),
                    remove: () => mut.removePal(p.id),
                    editBirthdate: birthdate.open,
                  },
                }}
              />
            ))}
            <button
              type="button"
              className="pal-add"
              onClick={mut.addPal}
              disabled={divers.length > 0 && divers.every((d) => assignedIds.has(d.id))}
            >
              <Icon.Plus />
              Ajouter une palanquée
            </button>
          </div>
        </div>
      </div>

      {showQuickDiver && (
        <DiverQuickAdd
          allowBapteme
          onClose={() => setShowQuickDiver(false)}
          onCreated={(d) => {
            setDivers((prev) => [...prev, d].sort((a, b) => a.nom.localeCompare(b.nom)));
            setShowQuickDiver(false);
          }}
          baptemeOnSave={mut.addBapteme}
        />
      )}
      {birthdate.diver && <BirthdateDialog diver={birthdate.diver} onSave={birthdate.save} onClose={birthdate.close} />}
    </div>
  );
}

export { ScreenPalanquees };
