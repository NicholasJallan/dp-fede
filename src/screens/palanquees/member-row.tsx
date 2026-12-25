// Ligne d'un membre de palanquée : rôle, rémunération, retrait.

import type { Aptitude, Diver, DiversById, PalContext, PalMembre } from '../../domain/types.ts';
import type { DiveRules } from '../../domain/rules-for.ts';
import React, { useEffect } from 'react';
import { Pill, diverFullName } from '../../components/components.tsx';
import { StatusIcon } from '../../components/icons.tsx';
import { gasQualSummary } from '../../domain/index.ts';
import { memberName } from './pal-issues.tsx';

const isEncadrantRolePf = (role: string) => /^(ENS|GP)-/.test(role || '');

interface AptitudeSelectProps {
  diver: Diver;
  value: Aptitude;
  palContext: PalContext;
  rules: DiveRules;
  onChange: (aptitude: Aptitude) => void;
  invalid: boolean;
}

function AptitudeSelect({ diver, value, palContext, rules, onChange, invalid }: AptitudeSelectProps) {
  const available = rules.rolesFor(diver, palContext);
  const single = available.length === 1 ? available[0] : null;
  // Une seule aptitude possible : sélection automatique (après rendu).
  useEffect(() => {
    if (single && !value) onChange(single);
  }, [single, value]); // eslint-disable-line react-hooks/exhaustive-deps
  if (available.length === 0) return <span className="muted apt-fixed">Aucune aptitude</span>;
  return (
    <select
      className={`input role-sel ${invalid ? 'invalid' : ''}`}
      value={value || ''}
      aria-label={`Aptitude de ${diverFullName(diver)}`}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Aptitude…</option>
      {available.map((a) => (
        <option key={a} value={a}>
          {a}
        </option>
      ))}
      {value && !available.includes(value) && <option value={value}>{value} (non justifiée)</option>}
    </select>
  );
}

interface RemunereToggleProps {
  m: PalMembre;
  d: Diver;
  onChange: (remunere: boolean) => void;
}

// Polynésie : encadrement rémunéré ou bénévole (LP 5, LP 18) ; toujours
// rémunéré dans une structure lucrative.
function RemunereToggle({ m, d, onChange }: RemunereToggleProps) {
  const on = typeof m.remunere === 'boolean' ? m.remunere : !!d.pf?.patente;
  return (
    <label className="qualif-toggle remunere">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      Rémunéré
    </label>
  );
}

interface MemberRowProps {
  m: PalMembre;
  diversById: DiversById;
  flagged: boolean;
  palContext: PalContext;
  rules: DiveRules;
  showRemunere: boolean;
  onAptitude: (aptitude: Aptitude) => void;
  onRemunere: (remunere: boolean) => void;
  onRemove: () => void;
}

export function MemberRow({
  m,
  diversById,
  flagged,
  palContext,
  rules,
  showRemunere,
  onAptitude,
  onRemunere,
  onRemove,
}: MemberRowProps) {
  const name = memberName(m, diversById);
  const d = m._bapteme ? null : diversById[m.diverId || ''];
  if (!m._bapteme && !d) return null;
  const level = d ? d.niveau_encadrant || d.niveau_plongeur || '?' : 'Bapt.';
  return (
    <div className={`diver-row ${flagged ? 'flagged' : ''}`}>
      <span className="lvl">{level}</span>
      <div className="name">
        <b>{name}</b>
        <small>{d ? gasQualSummary(d).join(' ') : 'Baptême, hors annuaire'}</small>
        <span className="flag">
          <StatusIcon tone="err" />
          Règle bloquante
        </span>
      </div>
      {!d ? (
        <span className="apt-fixed">
          <Pill>Baptême</Pill>
        </span>
      ) : (
        <AptitudeSelect
          diver={d}
          value={m.aptitude}
          palContext={palContext}
          rules={rules}
          invalid={flagged}
          onChange={onAptitude}
        />
      )}

      <button type="button" className="x" aria-label={`Retirer ${name} de la palanquée`} onClick={onRemove}>
        ×
      </button>
      {showRemunere && d && isEncadrantRolePf(m.aptitude) && <RemunereToggle m={m} d={d} onChange={onRemunere} />}
    </div>
  );
}
