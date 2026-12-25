// DP Assistant — Ouverture de la saisie rapide de date de naissance :
// d'office quand un plongeur sans date rejoint une palanquée (une seule fois
// par plongeur si le DP répond « Plus tard »), ou depuis l'alerte AGE_UNKNOWN.
// Réservé aux rôles qui peuvent modifier l'annuaire.

import type { Diver, DiversById } from '../../domain/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import { useState } from 'react';
import { api } from '../../api/api.ts';
import { useClub } from '../../club/club-context.tsx';
import { diverToForm, formToPayload } from '../../components/diver-payload.ts';

export function useBirthdatePrompt({
  diversById,
  setDivers,
}: {
  diversById: DiversById;
  setDivers: Dispatch<SetStateAction<Diver[]>>;
}) {
  const canEdit = useClub().can('divers.write');
  const [diverId, setDiverId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(() => new Set<string>());

  const open = (id: string) => {
    if (diversById[id]) setDiverId(id);
  };
  const promptIfMissing = (id: string) => {
    const d = diversById[id];
    if (canEdit && d && !d.date_naissance && !dismissed.has(id)) setDiverId(id);
  };
  const close = () => {
    if (diverId) setDismissed((prev) => new Set([...prev, diverId]));
    setDiverId(null);
  };
  // PUT /api/divers/:id réécrit la fiche entière : on renvoie la fiche lue.
  const save = async (iso: string) => {
    const d = diverId ? diversById[diverId] : null;
    if (!d) return;
    await api.divers.update(d.id, formToPayload({ ...diverToForm(d), date_naissance: iso }));
    setDivers((prev) => prev.map((x) => (x.id === d.id ? { ...x, date_naissance: iso } : x)));
    setDiverId(null);
  };

  return {
    diver: diverId ? diversById[diverId] || null : null,
    open: canEdit ? open : undefined,
    promptIfMissing,
    close,
    save,
  };
}
