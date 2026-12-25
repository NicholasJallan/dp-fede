// DP Assistant — Dépôt de la fiche dans le Google Drive du club : fait par le
// serveur, sans action du DP. L'écran suit l'avancement tant qu'il est ouvert.

import { errorMessage } from '../../api/errors.ts';
import type { Dive } from '../../domain/types.ts';
import React, { useEffect, useState } from 'react';
import { Icon, StatusIcon } from '../../components/icons.tsx';
import { DiveCycle } from '../../components/dive-cycle.tsx';
import { api } from '../../api/api.ts';
import { isDeposited } from '../../club/drive-state.ts';

const POLL_MS = 15_000;

function useDepositState(diveId: string, active: boolean) {
  const [dive, setDive] = useState<Partial<Dive>>({ status: 'archived' });
  const done = isDeposited(dive);
  useEffect(() => {
    if (!active || done) return undefined;
    let cancelled = false;
    const read = async () => {
      try {
        const remote = await api.dives.getRemote(diveId);
        if (!cancelled && remote) setDive(remote);
      } catch (err) {
        console.warn('[DP] état du dépôt Drive indisponible :', errorMessage(err));
      }
    };
    read();
    const id = setInterval(read, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [diveId, active, done]);
  return { dive, done };
}

interface ClubDriveDepositProps {
  diveId: string;
  confirmed: boolean;
  online: boolean;
}

export function ClubDriveDeposit({ diveId, confirmed, online }: ClubDriveDepositProps) {
  const { dive, done } = useDepositState(diveId, confirmed && online);
  return (
    <section className="card" aria-labelledby="archive-drive">
      <div className="card-head">
        <h2 id="archive-drive">Google Drive du club</h2>
        <span className="hint">Automatique</span>
      </div>
      <div className="card-body stack">
        <DiveCycle dive={confirmed ? dive : { status: 'in_progress' }} hasDrive />
        <p className="doc-status" role="status">
          <StatusIcon tone={done ? 'ok' : 'info'} />
          {done
            ? 'Fiche et check-list déposées, contenu vérifié.'
            : 'Le serveur dépose la fiche et la check-list, et réessaie jusqu’au succès. Vous pouvez quitter cette page.'}
        </p>
        {dive.drive_link && (
          <div className="row">
            <a className="btn" href={dive.drive_link} target="_blank" rel="noopener noreferrer">
              <Icon.External />
              Ouvrir la fiche
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
