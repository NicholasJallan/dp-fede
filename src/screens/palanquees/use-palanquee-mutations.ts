// Modifications des palanquées : ajout, retrait, rôle, paramètres.

import type { DiveRules } from '../../domain/rules-for.ts';
import type { Answers, Aptitude, Diver, DiversById, PalMembre, PalMode, Palanquee } from '../../domain/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import type { BaptemeDiver } from '../../components/diver-quick-add.tsx';
import { clampProfMax, minDtr, sortMembresForFiche } from '../../domain/index.ts';
import { isEncadrantRole, withDtrFor, palContextOf, hardLimitFor, DRAFT_PAL } from './pal-limits.ts';

const nextPalId = (pals: Palanquee[]) => 'p' + (Math.max(0, ...pals.map((p) => parseInt(p.id.slice(1), 10) || 0)) + 1);

export function usePalanqueeMutations({
  setPalanquees,
  diversById,
  dpDiver,
  siteMax,
  defaultMode,
  answers,
  rules,
}: {
  setPalanquees: Dispatch<SetStateAction<Palanquee[]>>;
  diversById: DiversById;
  dpDiver: Diver | null | undefined;
  siteMax: number;
  defaultMode: PalMode | undefined;
  answers: Answers;
  rules: DiveRules;
}) {
  const derivePalNom = (index: number, membres: PalMembre[]) => {
    const enc = membres.find((m) => isEncadrantRole(m.aptitude));
    const prenom = enc && !enc._bapteme ? diversById[enc.diverId || '']?.prenom || null : null;
    return `Palanquée ${index + 1}${prenom ? ` ${prenom}` : ''}`;
  };
  // Toute mutation qui change la profondeur ajuste la DTR prévue (minimum 1 min / 10 m).
  const mapPal = (palId: string, fn: (pal: Palanquee, index: number) => Palanquee) =>
    setPalanquees((prev) => prev.map((p, i) => (p.id === palId ? withDtrFor(p, fn(p, i)) : p)));
  const autoAptitude = (d: Diver | undefined, pal: Palanquee) => {
    const apts = d ? rules.rolesFor(d, palContextOf(rules, pal)) : [];
    return apts.length === 1 ? apts[0] : '';
  };
  const newPal = (id: string, index: number, membres: PalMembre[], profMax: number): Palanquee => ({
    id,
    nom: derivePalNom(index, membres),
    nomAuto: true,
    mode: defaultMode,
    membres,
    profMax,
    duree: 35,
    dtr: minDtr(profMax),
    melanges: ['Air'],
    no_deco: !answers.paliers,
    shot_line: !!answers.shot_line,
  });

  return {
    addToPal: (palId: string, diverId: string) =>
      mapPal(palId, (p, i) => {
        if (p.membres.find((m) => m.diverId === diverId)) return p;
        const membres = sortMembresForFiche([
          ...p.membres,
          { diverId, aptitude: autoAptitude(diversById[diverId], p) },
        ]);
        return {
          ...p,
          membres,
          nom: p.nomAuto ? derivePalNom(i, membres) : p.nom,
          profMax: clampProfMax(p.profMax, hardLimitFor(rules, p, membres, dpDiver, siteMax)),
        };
      }),
    removeFromPal: (palId: string, memberId: string) =>
      mapPal(palId, (p, i) => {
        const membres = p.membres.filter((m) => (m._bapteme ? m.id !== memberId : m.diverId !== memberId));
        return { ...p, membres, nom: p.nomAuto ? derivePalNom(i, membres) : p.nom };
      }),
    setAptitude: (palId: string, diverId: string, aptitude: Aptitude) =>
      mapPal(palId, (p, i) => {
        let membres = p.membres.map((m) => (!m._bapteme && m.diverId === diverId ? { ...m, aptitude } : m));
        // Propage l'aptitude aux membres sans aptitude si elle leur est ouverte.
        const ctx = palContextOf(rules, p, membres);
        membres = sortMembresForFiche(
          membres.map((m) => {
            if (m.aptitude || m._bapteme || !diversById[m.diverId || '']) return m;
            return rules.rolesFor(diversById[m.diverId || ''], ctx).includes(aptitude) ? { ...m, aptitude } : m;
          }),
        );
        return {
          ...p,
          membres,
          nom: p.nomAuto ? derivePalNom(i, membres) : p.nom,
          profMax: clampProfMax(p.profMax, hardLimitFor(rules, p, membres, dpDiver, siteMax)),
        };
      }),
    // Polynésie : encadrement rémunéré ou bénévole pour cette plongée (LP 5, LP 18).
    setRemunere: (palId: string, diverId: string, remunere: boolean) =>
      mapPal(palId, (p) => ({
        ...p,
        membres: p.membres.map((m) => (!m._bapteme && m.diverId === diverId ? { ...m, remunere } : m)),
      })),
    setField: <K extends keyof Palanquee>(palId: string, field: K, value: Palanquee[K]) =>
      mapPal(palId, (p) => ({ ...p, [field]: value, ...(field === 'nom' ? { nomAuto: false } : {}) })),
    toggleMelange: (palId: string, m: string) =>
      mapPal(palId, (p) => {
        const cur = p.melanges || [];
        return { ...p, melanges: cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m] };
      }),
    setProf: (palId: string, profMax: number) =>
      mapPal(palId, (p) => ({
        ...p,
        profMax: clampProfMax(profMax, hardLimitFor(rules, p, p.membres || [], dpDiver, siteMax)),
      })),
    toggleNoDeco: (palId: string) => mapPal(palId, (p) => ({ ...p, no_deco: !p.no_deco })),
    setMode: (palId: string, mode: PalMode | null | undefined) =>
      mapPal(palId, (p) => {
        // Les aptitudes « bonus formation » ne valent pas en exploration : vidées.
        const next = { ...p, mode };
        const ctx = palContextOf(rules, next);
        const membres = p.membres.map((m) => {
          const d = !m._bapteme && diversById[m.diverId || ''];
          return d && m.aptitude && !rules.rolesFor(d, ctx).includes(m.aptitude) ? { ...m, aptitude: '' } : m;
        });
        return { ...next, membres };
      }),
    addPal: () =>
      setPalanquees((prev) => {
        const limit = hardLimitFor(rules, { ...DRAFT_PAL, mode: defaultMode }, [], dpDiver, siteMax);
        return [...prev, newPal(nextPalId(prev), prev.length, [], Number.isFinite(limit) ? limit : 60)];
      }),
    addPalWithDiver: (diverId: string) =>
      setPalanquees((prev) => {
        const base = { ...DRAFT_PAL, mode: defaultMode };
        const membres = [{ diverId, aptitude: autoAptitude(diversById[diverId], base) }];
        const hardLimit = hardLimitFor(rules, base, membres, dpDiver, siteMax);
        return [...prev, newPal(nextPalId(prev), prev.length, membres, Number.isFinite(hardLimit) ? hardLimit : 60)];
      }),
    removePal: (palId: string) =>
      setPalanquees((prev) =>
        prev.filter((p) => p.id !== palId).map((p, i) => (p.nomAuto ? { ...p, nom: derivePalNom(i, p.membres) } : p)),
      ),
    addBapteme: (bap: BaptemeDiver) =>
      setPalanquees((prev) => {
        const member: PalMembre = { ...bap, aptitude: 'Baptême', _bapteme: true };
        if (prev.length === 0) {
          return [
            {
              id: 'p1',
              nom: 'Palanquée 1',
              membres: [member],
              profMax: 6,
              duree: 20,
              dtr: minDtr(6),
              melanges: ['Air'],
              no_deco: true,
              shot_line: false,
            },
          ];
        }
        const last = prev.length - 1;
        return prev.map((p, i) =>
          i === last ? { ...p, no_deco: true, membres: sortMembresForFiche([...p.membres, member]) } : p,
        );
      }),
  };
}
