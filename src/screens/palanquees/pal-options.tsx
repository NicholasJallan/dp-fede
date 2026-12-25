// Mélanges et options d'une palanquée.

import type { MelangeOption, PalType, Palanquee } from '../../domain/types.ts';
import type { ReactNode } from 'react';
import type { SetPalField } from './pal-params.tsx';
import React from 'react';

interface ChipToggleProps {
  on: boolean;
  locked?: boolean;
  reason?: string | null;
  onToggle: () => void;
  children: ReactNode;
}

function ChipToggle({ on, locked = false, reason, onToggle, children }: ChipToggleProps) {
  return (
    <label className={`qualif-toggle ${on ? 'on' : ''} ${locked ? 'locked' : ''}`}>
      <input type="checkbox" checked={on} disabled={locked} onChange={() => !locked && onToggle()} />
      {children}
      {locked && reason && <span className="why">({reason})</span>}
    </label>
  );
}

interface PalOptionsProps {
  pal: Palanquee;
  palType: PalType;
  melangesCatalog: MelangeOption[];
  siteShotLine: boolean;
  pfFormation: boolean;
  onToggleMelange: (melange: string) => void;
  onToggleNoDeco: () => void;
  onField: SetPalField;
}

export function PalOptions({
  pal,
  palType,
  melangesCatalog,
  siteShotLine,
  pfFormation,
  onToggleMelange,
  onToggleNoDeco,
  onField,
}: PalOptionsProps) {
  const melanges = pal.melanges || [];
  const isBapteme = palType === 'bapteme';
  return (
    <div className="pal-options">
      <fieldset>
        <legend>Mélanges</legend>
        <div className="qualif-row">
          {melangesCatalog.map(({ value, allowed, reason }) => (
            <ChipToggle
              key={value}
              on={melanges.includes(value)}
              locked={!allowed}
              reason={reason}
              onToggle={() => onToggleMelange(value)}
            >
              {value}
            </ChipToggle>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Options</legend>
        <div className="qualif-row">
          <ChipToggle on={!!(pal.no_deco || isBapteme)} locked={isBapteme} onToggle={onToggleNoDeco}>
            Sans palier obligatoire
          </ChipToggle>
          {siteShotLine && (
            <ChipToggle on={!!pal.shot_line} onToggle={() => onField('shot_line', !pal.shot_line)}>
              Shot-line
            </ChipToggle>
          )}
          {pfFormation && (
            <ChipToggle
              on={!!pal.derogation_formation_60}
              onToggle={() => onField('derogation_formation_60', !pal.derogation_formation_60)}
            >
              Formation jusqu'à 60 m (standards de l'organisme, art. 26)
            </ChipToggle>
          )}
        </div>
      </fieldset>
    </div>
  );
}
