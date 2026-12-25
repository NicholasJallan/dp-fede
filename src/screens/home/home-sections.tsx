// Accueil : sections de plongées et dépôts Drive en attente.

import type { ReactNode } from 'react';
import React from 'react';
import { Notice } from '../../components/ui.tsx';
import { Icon } from '../../components/icons.tsx';
import { DiveListSkeleton } from '../home-parts.tsx';

interface PendingDriveNoticeProps {
  count: number;
  online: boolean;
  finalizing: boolean;
  message: string;
  onFinalize: () => void;
  onDisable: () => void;
}

export function PendingDriveNotice({
  count,
  online,
  finalizing,
  message,
  onFinalize,
  onDisable,
}: PendingDriveNoticeProps) {
  return (
    <Notice
      tone="info"
      live
      title={`${count} plongée${count > 1 ? 's' : ''} archivée${count > 1 ? 's' : ''} sans copie Google Drive`}
      actions={
        <>
          <button type="button" className="btn primary" onClick={onFinalize} disabled={!online || finalizing}>
            {finalizing ? (
              <>
                <span className="spin">
                  <Icon.Refresh />
                </span>
                Dépôt en cours…
              </>
            ) : (
              'Déposer une copie sur Google Drive'
            )}
          </button>
          <button type="button" className="btn ghost" onClick={onDisable}>
            Ne plus proposer sur cet appareil
          </button>
        </>
      }
    >
      <p>
        {online
          ? 'Les PDF sont archivés par le club ; la copie dans votre Google Drive est facultative.'
          : 'La copie reprendra au retour du réseau.'}
      </p>
      {message && <p className="num small">{message}</p>}
    </Notice>
  );
}

interface DiveSectionProps {
  id: string;
  title: ReactNode;
  count: number;
  loading: boolean;
  empty: ReactNode;
  children: ReactNode;
}

export function DiveSection({ id, title, count, loading, empty, children }: DiveSectionProps) {
  return (
    <section className="dive-section" aria-labelledby={id}>
      <div className="section-head">
        <h2 id={id}>{title}</h2>
        {!loading && <span className="count">{count}</span>}
      </div>
      <div className="dive-list">{loading ? <DiveListSkeleton /> : count === 0 ? empty : children}</div>
    </section>
  );
}
