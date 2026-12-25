// DP Assistant — Formulaire plongeur partagé : création rapide (profil,
// palanquées) et édition complète (annuaire). Un seul jeu de règles de
// saisie (niveaux, aptitudes de droit, cascades nitrox / trimix).

import type { NiveauEncadrant, NiveauPlongeur } from '../domain/types.ts';
import type { DiverForm } from './diver-payload.ts';
import type { DiverFormState, SetField } from './use-diver-form.ts';
import React from 'react';
import { Alert, Field } from './ui.tsx';
import { DIPLOMES_PRO } from '../domain/index.ts';
import { useClub } from '../club/club-context.tsx';
import { diplomeProHint } from './diver-payload.ts';
import {
  RECYCLEURS,
  TRIMIX_QUALS,
  NIVEAUX_PLONGEUR,
  NIVEAUX_ENCADRANT,
  nitroxPrereq,
  trimixPrereq,
} from './diver-form-rules.ts';
import { AptitudesGroup, ChipGroup, Chip } from './diver-form-chips.tsx';
import { MinorFields, ProvenanceFields } from './diver-form-extra.tsx';
import { PfFields } from './diver-form-pf.tsx';

export { CLUB_FIELDS, emptyDiver, diverToForm, formToPayload, sourceLabel } from './diver-payload.ts';

export {
  NIVEAUX_PLONGEUR,
  NIVEAUX_ENCADRANT,
  plongeurForEncadrant,
  toggleTrimixQual,
  nitroxPrereq,
  trimixPrereq,
  validateDiverForm,
} from './diver-form-rules.ts';

interface DiverFormFieldsProps {
  f: DiverFormState;
}

/** Champs complets d'un plongeur (hors baptême). */
export function DiverFormFields({ f }: DiverFormFieldsProps) {
  const { form, setField } = f;
  const isPf = useClub().jurisdiction === 'PF';
  return (
    <>
      <div className="grid-2">
        <Field label="Prénom">
          <input
            className="input"
            autoComplete="off"
            value={form.prenom}
            onChange={(e) => setField('prenom', e.target.value)}
          />
        </Field>
        <Field label="Nom" required>
          <input
            className="input"
            autoComplete="off"
            value={form.nom}
            onChange={(e) => setField('nom', e.target.value)}
          />
        </Field>
      </div>
      <div className="grid-2">
        <Field label="Numéro de licence">
          <input
            className="input mono"
            value={form.licence}
            placeholder="A-29-001234"
            onChange={(e) => setField('licence', e.target.value)}
          />
        </Field>
        <Field label="Fin de licence" hint="Date de fin de validité (alerte à l'échéance).">
          <input
            className="input mono"
            type="date"
            value={form.licence_fin || ''}
            onChange={(e) => setField('licence_fin', e.target.value)}
          />
        </Field>
      </div>
      <div className="grid-2">
        <Field
          label="Niveau plongeur"
          hint={form.niveau_encadrant ? 'N3 pour un encadrant (N2 possible pour un E1).' : undefined}
        >
          <select
            className="input"
            value={form.niveau_plongeur || ''}
            disabled={!!form.niveau_encadrant && form.niveau_encadrant !== 'E1'}
            onChange={(e) => setField('niveau_plongeur', e.target.value as NiveauPlongeur)}
          >
            <option value="">Aucun (débutant)</option>
            {NIVEAUX_PLONGEUR.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Niveau encadrant" hint="Cadre associatif : MF1 = E3, MF2 / BEPPA = E4.">
          <select
            className="input"
            value={form.niveau_encadrant || ''}
            onChange={(e) => f.setNiveauEncadrant(e.target.value as NiveauEncadrant)}
          >
            <option value="">Aucun</option>
            {NIVEAUX_ENCADRANT.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!form.niveau_plongeur && !form.niveau_encadrant && (
        <Alert tone="warn">
          Sans niveau : licencié débutant, autorisé en baptême ou PE20 uniquement, dans une palanquée de formation
          (enseignant E1 à E4).
        </Alert>
      )}
      <AptitudesGroup form={form} setField={setField} />
      <ChipGroup label="Nitrox">
        {['PN', 'PN-C'].map((q) => {
          const on = form.nitrox.includes(q);
          const reason = nitroxPrereq(form, q);
          return (
            <Chip
              key={q}
              on={on}
              locked={(q === 'PN' && form.nitrox.includes('PN-C')) || (!!reason && !on)}
              title={reason}
              onToggle={() => f.toggleNitrox(q)}
            >
              {q}
              {q === 'PN-C' ? ' (inclut PN)' : ''}
              {reason && !on ? ` (${reason})` : ''}
            </Chip>
          );
        })}
      </ChipGroup>
      <ChipGroup label="Trimix, héliox (PTH)" hint="PTH-70 inclut PTH-40, PTH-120 inclut PTH-70 (annexe III-18 a).">
        {TRIMIX_QUALS.map((q) => {
          const on = form.trimix.includes(q);
          const reason = trimixPrereq(form, q);
          return (
            <Chip key={q} on={on} locked={!!reason && !on} title={reason} onToggle={() => f.toggleTrimix(q)}>
              {q}
              {reason && !on ? ` (${reason})` : ''}
            </Chip>
          );
        })}
      </ChipGroup>
      <ChipGroup label="Recycleur">
        {RECYCLEURS.map((q) => (
          <Chip key={q} on={form.recycleurs.includes(q)} onToggle={() => f.toggleRecycleur(q)}>
            {q}
          </Chip>
        ))}
      </ChipGroup>
      <div className="grid-2">
        <Field label="Diplôme professionnel" hint={diplomeProHint(form)}>
          <select className="input" value={form.diplome_pro} onChange={(e) => f.setDiplomePro(e.target.value)}>
            <option value="">Aucun</option>
            {Object.entries(DIPLOMES_PRO).map(([code, { label }]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <ChipGroup label="Autres qualifications">
          <Chip on={!!form.rifap} onToggle={() => setField('rifap', !form.rifap)}>
            RIFAP
          </Chip>
          <Chip on={!!form.tiv} onToggle={() => setField('tiv', !form.tiv)}>
            TIV
          </Chip>
        </ChipGroup>
      </div>
      <div className="grid-2">
        <Field
          label="Certificat médical (date d'émission)"
          required={!isPf}
          hint={
            isPf ? 'Exigé des encadrants et des plongeurs à antécédents (arrêté n° 199 CM, art. 12 et 13).' : undefined
          }
        >
          <input
            className="input mono"
            type="date"
            value={form.medical}
            onChange={(e) => setField('medical', e.target.value)}
          />
        </Field>
        <Field
          label="Date de naissance"
          hint={
            isPf
              ? 'Autonomie réservée aux majeurs (loi du pays n° 2017-44, LP 4).'
              : 'Autonomie PA-12/PA-20 dès 16 ans, PA-40 dès 17 ans ; PA-60 et trimix réservés aux majeurs.'
          }
        >
          <input
            className="input mono"
            type="date"
            value={form.date_naissance || ''}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setField('date_naissance', e.target.value)}
          />
        </Field>
      </div>
      <MinorFields form={form} setField={setField} />
      <PfFields form={form} setField={setField} open={isPf || !!form.pf} />
      <Field label="Notes" hint="Pas d'information médicale : seule la date du certificat est conservée.">
        <textarea
          className="textarea"
          rows={2}
          value={form.notes}
          onChange={(e) => setField('notes', e.target.value)}
        />
      </Field>
      <ProvenanceFields form={form} />
    </>
  );
}

interface BaptemeFieldsProps {
  form: DiverForm;
  setField: SetField;
}

export function BaptemeFields({ form, setField }: BaptemeFieldsProps) {
  return (
    <div className="grid-2">
      <Field label="Prénom">
        <input className="input" value={form.prenom} onChange={(e) => setField('prenom', e.target.value)} />
      </Field>
      <Field label="Nom">
        <input className="input" value={form.nom} onChange={(e) => setField('nom', e.target.value)} />
      </Field>
    </div>
  );
}
