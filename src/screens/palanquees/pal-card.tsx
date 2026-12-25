// DP Assistant — Carte d'une palanquée : en-tête, alarme de blocage, mode,
// paramètres prévus, mélanges, membres, règles appliquées.
//
// Une palanquée bloquée (issue tone 'err') est encadrée en rouge détresse,
// avec un résumé en tête et ses plongeurs concernés surlignés. Chaque règle
// affiche son texte et sa référence (Code du sport, ou loi du pays et arrêté
// n° 199 CM en Polynésie), sans survol. Rôles, mode et plafond viennent des
// règles de la juridiction (ctx.rules).

import type {
  Aptitude,
  DiversById,
  Issue,
  Jurisdiction,
  MelangeOption,
  PalContext,
  PalMode,
  PalType,
  Palanquee,
} from '../../domain/types.ts';
import type { DiveRules } from '../../domain/rules-for.ts';
import type { SetPalField } from './pal-params.tsx';
import React from 'react';
import { Icon } from '../../components/icons.tsx';
import { PAL_TYPE_LABELS } from '../../domain/index.ts';
import { memberName, PalAlarm, IssueList } from './pal-issues.tsx';
import { PalModeToggle, PalParams } from './pal-params.tsx';
import { PalOptions } from './pal-options.tsx';
import { MemberRow } from './member-row.tsx';

/** Palanquée évaluée selon les règles du lieu, et actions de l'écran. */
export interface PalCardContext {
  diversById: DiversById;
  issues: Issue[];
  palType: PalType;
  palContext: PalContext;
  hardLimit: number;
  rules: DiveRules;
  jurisdiction: Jurisdiction;
  lucratif: boolean;
  melangesCatalog: MelangeOption[];
  siteShotLine: boolean;
  actions: {
    setField: SetPalField;
    setProf: (value: number) => void;
    setMode: (mode: PalMode) => void;
    toggleMelange: (melange: string) => void;
    toggleNoDeco: () => void;
    setAptitude: (diverId: string, aptitude: Aptitude) => void;
    setRemunere: (diverId: string, remunere: boolean) => void;
    removeMember: (id: string) => void;
    remove: () => void;
    editBirthdate?: (diverId: string) => void;
  };
}

interface PalCardProps {
  pal: Palanquee;
  index: number;
  ctx: PalCardContext;
}

export function PalCard({ pal, index, ctx }: PalCardProps) {
  const {
    diversById,
    issues,
    palType,
    palContext,
    hardLimit,
    melangesCatalog,
    siteShotLine,
    rules,
    jurisdiction,
    lucratif,
    actions,
  } = ctx;
  const pf = jurisdiction === 'PF';
  const blocking = issues.filter((v) => v.tone === 'err');
  const flagged = new Set(blocking.flatMap((v) => v.ids || []));
  const flaggedNames = pal.membres
    .filter((m) => flagged.has((m._bapteme ? m.id : m.diverId) || ''))
    .map((m) => memberName(m, diversById));
  const titleId = `pal-${pal.id}-title`;

  return (
    <article
      className={['pal', pal.membres.length > 0 && `kind-${palType}`, blocking.length > 0 && 'is-blocked']
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={titleId}
    >
      <div className="pal-head">
        <span className="pal-num" id={titleId}>
          P{index + 1}
        </span>
        <input
          className="input"
          value={pal.nom}
          aria-label={`Nom de la palanquée ${index + 1}`}
          onChange={(e) => actions.setField('nom', e.target.value)}
        />
        <span className="pal-type">{PAL_TYPE_LABELS[palType] || palType}</span>
        <button type="button" className="btn ghost icon" aria-label={`Supprimer ${pal.nom}`} onClick={actions.remove}>
          <Icon.Trash />
        </button>
      </div>
      {blocking.length > 0 && <PalAlarm blocking={blocking} flaggedNames={flaggedNames} />}
      <div className="pal-body">
        <PalModeToggle pal={pal} rules={rules} onChange={actions.setMode} />
        <PalParams pal={pal} hardLimit={hardLimit} pf={pf} onProf={actions.setProf} onField={actions.setField} />
        <PalOptions
          pal={pal}
          palType={palType}
          melangesCatalog={melangesCatalog}
          siteShotLine={siteShotLine}
          pfFormation={pf && rules.palMode(pal) === 'enseignement'}
          onToggleMelange={actions.toggleMelange}
          onToggleNoDeco={actions.toggleNoDeco}
          onField={actions.setField}
        />
        <div className="pal-members">
          {pal.membres.length === 0 && <p className="muted">Aucun plongeur. Ajoutez-en depuis l'annuaire.</p>}
          {pal.membres.map((m) => (
            <MemberRow
              key={m._bapteme ? `b${m.id}` : m.diverId}
              m={m}
              diversById={diversById}
              flagged={flagged.has((m._bapteme ? m.id : m.diverId) || '')}
              palContext={palContext}
              rules={rules}
              showRemunere={pf && !lucratif}
              onAptitude={(apt) => actions.setAptitude(m.diverId || '', apt)}
              onRemunere={(v) => actions.setRemunere(m.diverId || '', v)}
              onRemove={() => actions.removeMember((m._bapteme ? m.id : m.diverId) || '')}
            />
          ))}
        </div>
        <IssueList issues={issues} onBirthdate={actions.editBirthdate} jurisdiction={jurisdiction} />
      </div>
    </article>
  );
}
