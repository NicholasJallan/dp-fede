// DP Assistant — « N'a pas plongé » : plongeurs restés à bord, ou revenus
// aussitôt après le départ. Décocher un plongeur annule son renoncement.
// Le reste de la palanquée est contrôlé tout de suite : sans son guide ou son
// binôme, elle peut ne plus avoir le droit de plonger.

import type { Abandons, DiversById, Palanquee } from '../../domain/types.ts';
import React, { useState } from 'react';
import { Dialog } from '../../components/dialog.tsx';
import { Alert } from '../../components/ui.tsx';
import { formatAbandon, memberKey, MOTIF_MAX, sortMembresForFiche } from '../../domain/index.ts';
import { memberLabel } from './member-label.ts';

export type PalStage = 'surface' | 'water' | 'out';

const REMAINING_ADVICE: Record<PalStage, string> = {
  surface: 'Ne la laissez pas partir ainsi : si elle ne plonge pas, cochez aussi les autres.',
  water: "Rappelez les plongeurs encore à l'eau.",
  out: "L'écart sera inscrit sur la fiche à l'archivage.",
};

interface AbandonDialogProps {
  pal: Palanquee;
  palLabel: string;
  diversById: DiversById;
  abandons: Abandons;
  stage: PalStage;
  /** Infractions de la palanquée réduite aux plongeurs non cochés. */
  remainingErrors: (selected: ReadonlySet<string>) => string[];
  onCancel: () => void;
  onConfirm: (selected: ReadonlySet<string>, motif: string) => void;
}

export function AbandonDialog(props: AbandonDialogProps) {
  const { pal, palLabel, diversById, abandons, stage, remainingErrors, onCancel, onConfirm } = props;
  const membres = sortMembresForFiche(pal.membres || []);
  const keys = membres.map((m) => memberKey(pal, m));
  const noted = keys.filter((key) => abandons[key]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(noted));
  const [motif, setMotif] = useState('');
  const all = selected.size === keys.length;
  const added = keys.some((key) => selected.has(key) && !abandons[key]);
  const changed = added || noted.some((key) => !selected.has(key));
  const errors = selected.size > 0 && !all ? remainingErrors(selected) : [];
  const toggle = (key: string, on: boolean) =>
    setSelected(new Set(on ? [...selected, key] : [...selected].filter((k) => k !== key)));

  return (
    <Dialog
      title={`N'a pas plongé : ${palLabel}`}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            Annuler
          </button>
          <button
            type="button"
            className="btn primary lg"
            onClick={() => onConfirm(selected, motif)}
            disabled={!changed}
          >
            Enregistrer
          </button>
        </>
      }
    >
      <p>
        Cochez les plongeurs restés à bord ou revenus aussitôt. Ils restent inscrits sur la fiche de sécurité, avec
        l'heure et le motif.
      </p>
      <fieldset className="field abandon-list">
        <legend>Plongeurs</legend>
        {membres.map((m) => {
          const key = memberKey(pal, m);
          const previous = abandons[key];
          return (
            <label key={key} className={`qualif-toggle ${selected.has(key) ? 'on' : ''}`}>
              <input type="checkbox" checked={selected.has(key)} onChange={(e) => toggle(key, e.target.checked)} />
              <span>
                {memberLabel(m, diversById).name} <span className="num">{m.aptitude || '—'}</span>
                {previous && <small>{formatAbandon(previous)}</small>}
              </span>
            </label>
          );
        })}
        {keys.length > 1 && (
          <button type="button" className="btn" onClick={() => setSelected(new Set(all ? [] : keys))}>
            {all ? 'Tout décocher' : 'Toute la palanquée'}
          </button>
        )}
      </fieldset>
      {added && (
        <div className="field plain">
          <label htmlFor="abandon-motif">Motif (facultatif)</label>
          <input
            id="abandon-motif"
            type="text"
            className="input"
            maxLength={MOTIF_MAX}
            value={motif}
            placeholder="Matériel, conditions, choix personnel"
            onChange={(e) => setMotif(e.target.value)}
          />
        </div>
      )}
      {added && stage === 'water' && (
        <Alert tone="warn">Vérifiez que les plongeurs cochés sont bien sortis de l'eau.</Alert>
      )}
      {errors.length > 0 && (
        <Alert tone="err" title="Le reste de la palanquée n'est plus conforme">
          <ul className="abandon-errors">
            {errors.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p>{REMAINING_ADVICE[stage]}</p>
        </Alert>
      )}
    </Dialog>
  );
}
