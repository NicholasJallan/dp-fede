// DP Assistant — Tableau de bord d'exécution : une carte « cadran » par
// palanquée (prévu en gros chiffres, chronomètre, ENTRÉE / SORTIE,
// pressions de sortie).

import type { Abandon, Abandons, DiversById, PalMembre, Palanquee, Realise, Tone } from '../../domain/types.ts';
import type { ExitProgress } from '../../app/derive.ts';
import React, { memo } from 'react';
import { Icon, StatusIcon } from '../../components/icons.tsx';
import { Alert } from '../../components/ui.tsx';
import {
  abandonOf,
  formatAbandon,
  formatPaliers,
  getPalType,
  isPalAbandoned,
  memberKey,
  PAL_TYPE_LABELS,
  sortMembresForFiche,
} from '../../domain/index.ts';
import { useNow } from '../home-parts.tsx';
import { memberLabel } from './member-label.ts';
import { elapsedSeconds, formatChrono } from './time.ts';

const AIR_OUT = "panne d'air";

interface GaugeProps {
  label: string;
  value: string | number | null | undefined;
  unit: string;
  real?: string | number;
  missing?: boolean;
}

function Gauge({ label, value, unit, real, missing }: GaugeProps) {
  return (
    <div className="gauge">
      <span className="gauge-label">{label}</span>
      {missing ? (
        <span className="gauge-value is-missing">
          <StatusIcon tone="warn" />à saisir
        </span>
      ) : (
        <span className="gauge-value">
          {value}
          <small>{unit}</small>
        </span>
      )}
      {real != null && (
        <span className="gauge-real">
          réalisé{' '}
          <b>
            {real} {unit}
          </b>
        </span>
      )}
    </div>
  );
}

interface ChronoProps {
  debut: string | undefined;
  departAt: number | undefined;
  fin: string | undefined;
  duree: number;
  real: Realise | undefined;
}

function Chrono({ debut, departAt, fin, duree, real }: ChronoProps) {
  const inWater = !!debut && !fin;
  const now = useNow(1000, inWater);
  if (!debut) {
    return (
      <div className="chrono">
        <span className="chrono-label">Chronomètre</span>
        <span className="chrono-value is-idle">00:00:00</span>
        <span className="chrono-times">En surface</span>
      </div>
    );
  }
  const seconds = fin ? (Number(real?.duree) || 0) * 60 : elapsedSeconds(debut, now, departAt);
  const planned = (Number(duree) || 0) * 60;
  const ratio = planned > 0 ? Math.min(1, seconds / planned) : 0;
  const over = inWater && planned > 0 && seconds > planned;
  return (
    <div className="chrono" role="timer" aria-label={fin ? 'Durée de plongée' : "Temps écoulé depuis l'entrée"}>
      <span className="chrono-label">{fin ? 'Durée de plongée' : 'Temps écoulé'}</span>
      <span className="chrono-value">{formatChrono(seconds)}</span>
      <span className="chrono-times">
        <span>
          Entrée <b>{debut}</b>
        </span>
        <span>
          Sortie <b>{fin || '—'}</b>
        </span>
      </span>
      <div className="chrono-bar" aria-hidden="true">
        <span style={{ width: `${ratio * 100}%` }} />
      </div>
      {over && (
        <span className="chrono-alert" role="status">
          <StatusIcon tone="warn" />
          Durée prévue dépassée de {Math.floor((seconds - planned) / 60)} min
        </span>
      )}
    </div>
  );
}

interface PressureRowProps {
  pal: Palanquee;
  m: PalMembre;
  diversById: DiversById;
  value: string | undefined;
  abandon: Abandon | undefined;
  onChange: (value: string) => void;
}

function PressureRow({ pal, m, diversById, value, abandon, onChange }: PressureRowProps) {
  const { name, sub } = memberLabel(m, diversById);
  if (abandon) {
    return (
      <div className="pressure-row is-none">
        <span className="who">
          <span className="who-apt">{m.aptitude || '—'}</span>
          {name}
        </span>
        <span className="abandon-note">{formatAbandon(abandon)}</span>
      </div>
    );
  }
  const airOut = value === AIR_OUT;
  const id = `pr-${memberKey(pal, m)}`;
  return (
    <div className={`pressure-row ${airOut ? 'is-air-out' : ''}`}>
      <label className="who" htmlFor={id}>
        <span className="who-apt">{m.aptitude || '—'}</span>
        {name}
        {sub && <small>{sub}</small>}
      </label>
      <div className="unit-input">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={3}
          value={airOut ? '' : value || ''}
          disabled={airOut}
          placeholder="—"
          aria-label={`Pression de sortie de ${name} (bar)`}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
        />
        <span className="unit" aria-hidden="true">
          bar
        </span>
      </div>
      <button type="button" className="btn" aria-pressed={airOut} onClick={() => onChange(airOut ? '' : AIR_OUT)}>
        Panne d'air
      </button>
    </div>
  );
}

interface CadranState {
  cls: string;
  tone: Tone;
  label: string;
}

function stateOf(none: boolean, debut: string | undefined, fin: string | undefined, over: boolean): CadranState {
  if (none) return { cls: 'is-none', tone: 'muted', label: "N'a pas plongé" };
  if (fin) return { cls: 'is-out', tone: 'ok', label: 'Sortie' };
  if (debut) return { cls: `is-water${over ? ' is-overtime' : ''}`, tone: 'info', label: "À l'eau" };
  return { cls: 'is-surface', tone: 'muted', label: 'En surface' };
}

interface CadranProps {
  pal: Palanquee;
  index: number;
  diversById: DiversById;
  debut: string | undefined;
  departAt: number | undefined;
  fin: string | undefined;
  real: Realise | undefined;
  pressions: Record<string, string>;
  abandons: Abandons;
  /** Palanquée restante devenue non conforme après un renoncement. */
  alert: boolean | undefined;
  /** Première palanquée partie : la composition est figée, un renoncement se note. */
  started: boolean;
  onAbandon: (palId: string) => void;
  onStart: (palId: string) => void;
  onEnd: (pal: Palanquee) => void;
  onPressure: (key: string, value: string) => void;
}

// memo : une saisie ou un départ ne redessine que la carte concernée (tablettes
// modestes) ; les gestionnaires reçus sont stables et prennent la palanquée.
export const Cadran = memo(function Cadran({
  pal,
  index,
  diversById,
  debut,
  departAt,
  fin,
  real,
  pressions,
  abandons,
  alert,
  started,
  onAbandon,
  onStart,
  onEnd,
  onPressure,
}: CadranProps) {
  const membres = sortMembresForFiche(pal.membres || []);
  const none = isPalAbandoned(pal, abandons);
  const inWater = !none && !!debut && !fin;
  const now = useNow(15_000, inWater);
  const over = inWater && Number(pal.duree) > 0 && elapsedSeconds(debut, now, departAt) > Number(pal.duree) * 60;
  const st = stateOf(none, debut, fin, over);
  const titleId = `cadran-${pal.id}`;
  const renounce = started && membres.length > 0 && (
    <button type="button" className="btn cadran-abandon" onClick={() => onAbandon(pal.id)}>
      {none ? "Modifier « N'a pas plongé »" : "N'a pas plongé"}
    </button>
  );
  // Teinte du type (PA / PE / formation), comme les cartes de l'écran Palanquées.
  const palType = membres.length > 0 ? getPalType(membres, pal.mode) : null;
  return (
    <article
      className={['cadran', st.cls, palType && `kind-${palType}`].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
    >
      <header className="cadran-head">
        <span className="cadran-id">P{index + 1}</span>
        <h2 id={titleId}>{pal.nom || `Palanquée ${index + 1}`}</h2>
        {palType && !none && <span className="cadran-type">{PAL_TYPE_LABELS[palType]}</span>}
        <span className="cadran-state">
          <StatusIcon tone={st.tone} />
          {st.label}
        </span>
      </header>
      <ul className="cadran-members" aria-label="Membres et aptitudes">
        {membres.map((m, i) => {
          const { name } = memberLabel(m, diversById);
          const abandon = abandonOf(pal, m, abandons);
          return (
            <li key={m.diverId || m.id || i} className={abandon ? 'is-none' : undefined}>
              <span className="apt">{m.aptitude || '—'}</span>
              <span className="name">
                {name}
                {abandon && <span className="abandon-note">{formatAbandon(abandon)}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="gauges">
        <Gauge label="Profondeur" value={pal.profMax} unit="m" real={real?.profMax} />
        <Gauge label="Durée" value={pal.duree} unit="min" real={real?.duree} />
        <Gauge label="DTR" value={pal.dtr} unit="min" real={real?.dtr} missing={pal.dtr == null} />
      </div>
      {alert && (
        <Alert tone="err" className="cadran-alert" title="Reste de la palanquée non conforme">
          {debut ? "Rappelez les plongeurs encore à l'eau." : 'Ne la laissez pas partir ainsi.'}
        </Alert>
      )}
      {!none && <Chrono debut={debut} departAt={departAt} fin={fin} duree={pal.duree} real={real} />}
      {!none && !fin && (
        <div className="cadran-actions">
          {!debut ? (
            <button type="button" className="btn go block" onClick={() => onStart(pal.id)}>
              <Icon.Play />
              ENTRÉE
            </button>
          ) : (
            <button type="button" className="btn exit block" onClick={() => onEnd(pal)}>
              <Icon.Stop />
              SORTIE
            </button>
          )}
          {renounce}
        </div>
      )}
      {!none && fin && (
        <div className="cadran-done">
          <div className="cadran-done-head">
            <StatusIcon tone="ok" />
            Pressions de sortie
          </div>
          {formatPaliers(real) && (
            <p className="cadran-paliers">
              Paliers : <b>{formatPaliers(real)}</b>
            </p>
          )}
          {real?.commentaire && <p className="cadran-comment">{real.commentaire}</p>}
          <div className="pressure-list">
            {membres.map((m, i) => (
              <PressureRow
                key={m.diverId || m.id || i}
                pal={pal}
                m={m}
                diversById={diversById}
                value={pressions[memberKey(pal, m)]}
                abandon={abandonOf(pal, m, abandons)}
                onChange={(v) => onPressure(memberKey(pal, m), v)}
              />
            ))}
            {renounce}
          </div>
        </div>
      )}
      {none && <div className="cadran-none">{renounce}</div>}
    </article>
  );
});

interface ExecSummaryProps {
  exit: ExitProgress;
}

export function ExecSummary({ exit }: ExecSummaryProps) {
  return (
    <div className="exec-summary" role="status">
      <span className="item">
        <span className="num">{exit.water}</span>
        <span className="k">à l'eau</span>
      </span>
      <span className="item">
        <span className="num">
          {exit.out}/{exit.total}
        </span>
        <span className="k">sorties</span>
      </span>
      <span className="item">
        <span className="num">{exit.total - exit.out - exit.water}</span>
        <span className="k">en surface</span>
      </span>
      {exit.none > 0 && (
        <span className="item">
          <span className="num">{exit.none}</span>
          <span className="k">{exit.none > 1 ? "n'ont" : "n'a"} pas plongé</span>
        </span>
      )}
    </div>
  );
}
