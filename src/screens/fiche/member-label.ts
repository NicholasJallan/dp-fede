// Nom affiché d'un membre de palanquée (annuaire, ou baptisé saisi à la volée).

import type { Diver, DiversById, PalMembre } from '../../domain/types.ts';
import { diverFullName } from '../../components/format.ts';

export function memberLabel(m: PalMembre, diversById: DiversById) {
  if (m._bapteme) return { name: `${m.prenom || ''} ${(m.nom || '').toUpperCase()}`.trim(), sub: 'Baptême' };
  const d: Partial<Diver> = diversById[m.diverId || ''] || {};
  return { name: d.nom ? diverFullName(d) : '?', sub: d.licence || '' };
}
