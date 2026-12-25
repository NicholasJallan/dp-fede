// Cases à cocher du formulaire plongeur.

import type { ReactNode } from 'react';
import type { DiverForm } from './diver-payload.ts';
import type { SetField } from './use-diver-form.ts';
import React, { useId } from 'react';
import { APTITUDE_MAP } from '../domain/index.ts';

interface ChipProps {
  on: boolean;
  locked?: boolean;
  title?: string | null;
  onToggle: () => void;
  children: ReactNode;
}

export function Chip({ on, locked = false, title, onToggle, children }: ChipProps) {
  return (
    <label className={`qualif-toggle ${on ? 'on' : ''} ${locked ? 'locked' : ''}`} title={title || undefined}>
      <input type="checkbox" checked={on} disabled={locked} onChange={() => !locked && onToggle()} />
      {children}
    </label>
  );
}

interface ChipGroupProps {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}

export function ChipGroup({ label, hint, children }: ChipGroupProps) {
  const id = useId();
  return (
    <fieldset className="field" aria-describedby={hint ? `${id}-h` : undefined}>
      <legend className="field-label">{label}</legend>
      <div className="qualif-row">{children}</div>
      {hint && (
        <span className="field-hint" id={`${id}-h`}>
          {hint}
        </span>
      )}
    </fieldset>
  );
}

interface AptitudesGroupProps {
  form: DiverForm;
  setField: SetField;
}

export function AptitudesGroup({ form, setField }: AptitudesGroupProps) {
  const np = form.niveau_plongeur,
    ne = form.niveau_encadrant;
  const mandatory = new Set<string>(),
    optional = new Set<string>();
  [np, ne].forEach((l) => {
    if (l && APTITUDE_MAP?.[l]) {
      APTITUDE_MAP[l].mandatory.forEach((a) => mandatory.add(a));
      APTITUDE_MAP[l].optional.forEach((a) => optional.add(a));
    }
  });
  const all = [...mandatory, ...optional];
  if (all.length === 0) return null;
  const toggle = (a: string) => {
    const cur = form.aptitudes_sup || [];
    setField('aptitudes_sup', cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]);
  };
  return (
    <ChipGroup label="Aptitudes" hint="Les aptitudes verrouillées sont acquises de droit avec le niveau.">
      {all.map((a) => (
        <Chip
          key={a}
          on={mandatory.has(a) || (form.aptitudes_sup || []).includes(a)}
          locked={mandatory.has(a)}
          title={mandatory.has(a) ? 'Acquise de droit avec le niveau' : ''}
          onToggle={() => toggle(a)}
        >
          {a}
        </Chip>
      ))}
    </ChipGroup>
  );
}
