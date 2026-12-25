// État du formulaire plongeur et cascades de saisie.

import type { NiveauEncadrant } from '../domain/types.ts';
import type { DiverForm } from './diver-payload.ts';
import { useState, useEffect } from 'react';
import {
  plongeurForEncadrant,
  toggleTrimixQual,
  trimixPrereq,
  applyDiplomePro,
  applyNitrox,
} from './diver-form-rules.ts';

/** État + mutateurs du formulaire plongeur. */
export type DiverFormState = ReturnType<typeof useDiverForm>;

export type SetField = DiverFormState['setField'];

export function useDiverForm(initial: DiverForm) {
  const [form, setForm] = useState(initial);
  const setField = <K extends keyof DiverForm>(k: K, v: DiverForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Nettoyage des qualifications trimix dont les pré-requis disparaissent.
  useEffect(() => {
    const kept = form.trimix.filter((q) => !trimixPrereq(form, q));
    if (kept.length !== form.trimix.length) setForm((f) => ({ ...f, trimix: kept }));
  }, [form.nitrox, form.niveau_plongeur, form.niveau_encadrant]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    form,
    setForm,
    setField,
    setNiveauEncadrant: (ne: NiveauEncadrant) =>
      setForm((f) => ({
        ...f,
        niveau_encadrant: ne,
        niveau_plongeur: plongeurForEncadrant(ne, f.niveau_plongeur),
        rifap: ne ? true : f.rifap,
      })),
    setDiplomePro: (val: string) => setForm((f) => applyDiplomePro(f, val)),
    toggleNitrox: (val: string) => setForm((f) => applyNitrox(f, val)),
    toggleTrimix: (val: string) => setForm((f) => ({ ...f, trimix: toggleTrimixQual(f.trimix, val) })),
    toggleRecycleur: (val: string) =>
      setForm((f) => ({
        ...f,
        recycleurs: f.recycleurs.includes(val) ? f.recycleurs.filter((x) => x !== val) : [...f.recycleurs, val],
      })),
  };
}
