// Règles appliquées à une palanquée : liste, référence au texte, alarme.

import type { DiversById, Issue, PalMembre, Tone } from '../../domain/types.ts';
import React from 'react';
import { CdsLink, diverFullName } from '../../components/components.tsx';
import { StatusIcon } from '../../components/icons.tsx';
import { parseCdsRefs } from '../../domain/index.ts';

export function memberName(m: PalMembre, diversById: DiversById) {
  if (m._bapteme) return `${m.prenom || ''} ${(m.nom || '').toUpperCase()}`.trim();
  const d = diversById[m.diverId || ''];
  return d ? diverFullName(d) : '?';
}

interface IssueRefProps {
  refText?: string | null;
  jurisdiction: string | null | undefined;
}

// Référence lisible : article du Code du sport (lien Légifrance) ou annexe.
export function IssueRef({ refText, jurisdiction }: IssueRefProps) {
  if (!refText) return null;
  if (jurisdiction === 'PF') {
    const texte = /^LP\b/.test(refText) ? 'loi du pays n° 2017-44' : 'arrêté n° 199 CM';
    return (
      <span className="issue-ref">
        {texte} : {refText}
      </span>
    );
  }
  const arts = parseCdsRefs(refText);
  return (
    <span className="issue-ref">
      Code du sport : {arts.length > 0 ? <CdsLink refText={refText} compact /> : <span>annexe {refText}</span>}
    </span>
  );
}

const ISSUE_TAG: Partial<Record<Tone, string>> = { err: 'Bloquant', warn: 'Alerte', ok: 'Conforme' };

interface IssueListProps {
  issues: Issue[];
  onBirthdate?: (diverId: string) => void;
  jurisdiction: string | null | undefined;
}

interface BirthdateActionProps {
  diverId: string | undefined;
  onBirthdate: (diverId: string) => void;
}

function BirthdateAction({ diverId, onBirthdate }: BirthdateActionProps) {
  if (!diverId) return null;
  return (
    <button type="button" className="btn issue-action" onClick={() => onBirthdate(diverId)}>
      Saisir la date de naissance
    </button>
  );
}

export function IssueList({ issues, onBirthdate, jurisdiction }: IssueListProps) {
  return (
    <ul className="issue-list" aria-label="Règles appliquées">
      {issues.map((v, i) => (
        <li key={`${v.code}-${i}`} className={`issue ${v.tone}`} data-code={v.code}>
          <StatusIcon tone={v.tone} />
          <span className="issue-text">
            <b>{ISSUE_TAG[v.tone]} :</b>
            {v.text}
          </span>
          <IssueRef refText={v.ref} jurisdiction={jurisdiction} />
          {v.code === 'AGE_UNKNOWN' && onBirthdate && (
            <BirthdateAction diverId={v.ids?.[0]} onBirthdate={onBirthdate} />
          )}
        </li>
      ))}
    </ul>
  );
}

interface PalAlarmProps {
  blocking: Issue[];
  flaggedNames: string[];
}

export function PalAlarm({ blocking, flaggedNames }: PalAlarmProps) {
  const n = blocking.length;
  return (
    <div className="pal-alarm" role="alert">
      <div className="pal-alarm-title">
        <StatusIcon tone="err" />
        Palanquée bloquée : {n} règle{n > 1 ? 's' : ''} non respectée{n > 1 ? 's' : ''}
      </div>
      {flaggedNames.length > 0 && <p>Plongeurs concernés : {flaggedNames.join(', ')}.</p>}
      <p>Détail et références ci-dessous.</p>
    </div>
  );
}
