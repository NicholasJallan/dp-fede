// Paramètres prévus d'une palanquée : mode, profondeur, durée, DTR.

import type { PalMode, Palanquee } from '../../domain/types.ts';
import type { DiveRules } from '../../domain/rules-for.ts';
import type { ReactNode } from 'react';
import React, { useId } from 'react';
import { StatusIcon } from '../../components/icons.tsx';
import { minDtr, palGas } from '../../domain/index.ts';

/** Écrit un champ de la palanquée. */
export type SetPalField = <K extends keyof Palanquee>(field: K, value: Palanquee[K]) => void;

interface PalModeToggleProps {
  pal: Palanquee;
  rules: DiveRules;
  onChange: (mode: PalMode) => void;
}

const PAL_MODES: [PalMode, string][] = [
  ['enseignement', 'Enseignement'],
  ['exploration', 'Exploration'],
];

// Mode enseignement / exploration (A322-75) : choisi dès qu'un enseignant
// est présent ; un baptême est toujours de l'enseignement.
export function PalModeToggle({ pal, rules, onChange }: PalModeToggleProps) {
  const labelId = useId();
  const apts = pal.membres.map((m) => m.aptitude);
  if (!apts.some(rules.isEnseignantRole) || apts.includes('Baptême') || apts.includes('Débutant')) return null;
  const mode = rules.palMode(pal);
  return (
    <div className="pal-mode">
      <span className="pal-mode-label" id={labelId}>
        Type de plongée
      </span>
      <div className="seg" role="radiogroup" aria-labelledby={labelId}>
        {PAL_MODES.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => onChange(v)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface NumParamProps {
  label: string;
  unit: string;
  value: string | number | null | undefined;
  onChange: (value: number | null) => void;
  placeholder?: string;
  missing?: boolean;
  alert?: string;
  hint?: ReactNode;
  min?: number;
  max?: number;
}

function NumParam({ label, unit, value, onChange, placeholder, missing, alert, hint, min, max }: NumParamProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="pal-param">
      <label htmlFor={id}>{label}</label>
      <div className={`unit-input ${missing ? 'is-missing' : ''}`}>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value ?? ''}
          placeholder={placeholder}
          aria-describedby={hint || missing || alert ? hintId : undefined}
          onChange={(e) => onChange(e.target.value === '' ? null : parseFloat(e.target.value))}
        />
        <span className="unit" aria-hidden="true">
          {unit}
        </span>
      </div>
      {missing || alert ? (
        <span className="hint warn" id={hintId}>
          <StatusIcon tone="warn" />
          {missing ? 'À saisir' : alert}
        </span>
      ) : (
        hint && (
          <span className="hint" id={hintId}>
            {hint}
          </span>
        )
      )}
    </div>
  );
}

interface PalParamsProps {
  pal: Palanquee;
  hardLimit: number;
  pf: boolean;
  onProf: (value: number) => void;
  onField: SetPalField;
}

export function PalParams({ pal, hardLimit, pf, onProf, onField }: PalParamsProps) {
  const gas = palGas(pal.melanges);
  const dtrMin = minDtr(pal.profMax);
  return (
    <div className="pal-params">
      <NumParam
        label="Profondeur max"
        unit="m"
        value={pal.profMax}
        min={1}
        hint={Number.isFinite(hardLimit) ? `Plafond ${hardLimit} m` : undefined}
        onChange={(v) => onProf(v || 0)}
      />
      <NumParam label="Durée prévue" unit="min" value={pal.duree} min={1} onChange={(v) => onField('duree', v || 0)} />
      <NumParam
        label="DTR prévue"
        unit="min"
        value={pal.dtr}
        min={0}
        placeholder="à saisir"
        missing={pal.dtr == null}
        alert={pal.dtr != null && pal.dtr < dtrMin ? `Minimum ${dtrMin} min (1 min / 10 m)` : undefined}
        hint={`Min. ${dtrMin} min (1 min / 10 m)`}
        onChange={(v) => onField('dtr', v)}
      />
      {gas.bottomNitrox && (
        <NumParam
          label={gas.decoNitrox ? 'O₂ du gaz fond' : 'O₂ du nitrox'}
          unit="%"
          value={pal.o2}
          min={22}
          max={gas.bottomO2Max}
          placeholder="à saisir"
          missing={pal.o2 == null}
          hint="Contrôle de la MOD (PpO₂ 1,6 bar)"
          onChange={(v) => onField('o2', v)}
        />
      )}
      {pf && gas.trimix && (
        <>
          <NumParam
            label="O₂ du trimix"
            unit="%"
            value={pal.o2}
            min={5}
            max={50}
            placeholder="à saisir"
            missing={pal.o2 == null}
            hint="PpO₂ 1,6 bar (art. 29)"
            onChange={(v) => onField('o2', v)}
          />
          <NumParam
            label="Hélium du trimix"
            unit="%"
            value={pal.he}
            min={0}
            max={95}
            placeholder="à saisir"
            hint="PpN₂ 4 bar au plus (art. 31)"
            onChange={(v) => onField('he', v)}
          />
        </>
      )}
      {gas.decoNitrox && (
        <NumParam
          label="O₂ du gaz de déco"
          unit="%"
          value={pal.o2_deco}
          min={41}
          max={100}
          placeholder="ex. 80"
          hint="Gaz de déco : pas de MOD au fond"
          onChange={(v) => onField('o2_deco', v)}
        />
      )}
    </div>
  );
}
