// Formulaire plongeur : provenance de la fiche et mineurs.

import type { DiverForm } from './diver-payload.ts';
import type { SetField } from './use-diver-form.ts';
import React from 'react';
import { Alert, Field } from './ui.tsx';
import { isMinor, seasonChoices, seasonLabel } from '../club/season.ts';
import { sourceLabel } from './diver-payload.ts';

interface ProvenanceFieldsProps {
  form: DiverForm;
}

export function ProvenanceFields({ form }: ProvenanceFieldsProps) {
  if (!form.source || form.source === 'manuel') return null;
  return (
    <div className="grid-2">
      <Field label="Source" hint="Renseignée par l'import ; un nouvel import met cette fiche à jour.">
        <input className="input" value={sourceLabel(form.source)} readOnly />
      </Field>
      <Field label="Identifiant externe">
        <input className="input mono" value={form.external_id || '—'} readOnly />
      </Field>
    </div>
  );
}

interface MinorFieldsProps {
  form: DiverForm;
  setField: SetField;
}

// Mineur, ou champs déjà renseignés : représentant légal et autorisation
// parentale de la saison (alerte club si absente pour la saison en cours).
export function MinorFields({ form, setField }: MinorFieldsProps) {
  const minor = isMinor(form.date_naissance);
  if (!minor && !form.representant_legal && !form.autorisation_parentale_saison) return null;
  const current = seasonLabel();
  return (
    <>
      {minor && form.autorisation_parentale_saison !== current && (
        <Alert tone="warn">Plongeur mineur : autorisation parentale de la saison {current} à enregistrer.</Alert>
      )}
      <div className="grid-2">
        <Field label="Représentant légal" hint="Nom et téléphone du responsable légal.">
          <input
            className="input"
            maxLength={200}
            value={form.representant_legal || ''}
            onChange={(e) => setField('representant_legal', e.target.value)}
          />
        </Field>
        <Field label="Autorisation parentale (saison)" hint="Saison FFESSM du 15/09 au 14/09.">
          <select
            className="input mono"
            value={form.autorisation_parentale_saison || ''}
            onChange={(e) => setField('autorisation_parentale_saison', e.target.value)}
          >
            <option value="">Aucune</option>
            {seasonChoices(new Date(), form.autorisation_parentale_saison).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </>
  );
}
