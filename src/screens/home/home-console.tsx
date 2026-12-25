// Accueil : bandeau du directeur de plongée et reprise d'une plongée en cours.

import type { Dive } from '../../domain/types.ts';
import type { Role, User } from '../../api/types.ts';
import type { LoadDive } from '../../app/hooks/use-dive-actions.ts';
import type { DriveAuth } from './use-home-drive.ts';
import React from 'react';
import { Icon, StatusIcon } from '../../components/icons.tsx';
import { formatDate, formatDateLong, formatDateTime } from '../../components/format.ts';
import { useNow } from '../home-parts.tsx';
import { isOverdue } from '../../offline/dive-safety.ts';
import { roleLabel } from '../../club/permissions.ts';
import { diveKey } from './use-dives.ts';

interface HomeConsoleProps {
  user: User | null | undefined;
  driveAuth: DriveAuth;
  onNew: () => void;
  canWrite: boolean;
  role: Role | null;
}

export function HomeConsole({ user, driveAuth, onNew, canWrite, role }: HomeConsoleProps) {
  const now = useNow(30_000);
  const pending = driveAuth === 'pending-explicit';
  return (
    <section className="home-console" aria-labelledby="home-title">
      <div className="home-console-id">
        <img src="logo-ffessm.png" alt="" className="home-logo" width="52" height="52" />
        <div>
          <p className="home-clock">
            <span className="long">{formatDateLong(now)}</span>
            <span className="short">{formatDate(now)}</span>
            <b>{now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</b>
          </p>
          <h1 id="home-title">Préparer et diriger la plongée</h1>
          {user?.club_nom && <p className="home-club">{user.club_nom}</p>}
        </div>
      </div>
      <div className="home-console-action">
        {canWrite && (
          <button type="button" className="btn go lg" onClick={onNew} disabled={pending}>
            {pending ? (
              <>
                <Icon.Refresh />
                Autorisation Google Drive…
              </>
            ) : (
              <>
                <Icon.Plus />
                Nouvelle plongée
              </>
            )}
          </button>
        )}
        {!canWrite && (
          <span className="drive-state">
            <StatusIcon tone="info" />
            Rôle {roleLabel(role)} : consultation des plongées
          </span>
        )}
        {canWrite && driveAuth === 'ok' && (
          <span className="drive-state">
            <StatusIcon tone="ok" />
            Google Drive autorisé
          </span>
        )}
      </div>
    </section>
  );
}

interface ResumeCardProps {
  dives: Dive[];
  onResume: LoadDive;
}

export function ResumeCard({ dives, onResume }: ResumeCardProps) {
  const d = dives[0];
  const overdue = isOverdue(d);
  return (
    <section className={`resume-card ${overdue ? 'is-overdue' : ''}`} aria-labelledby="resume-title">
      <div>
        <span className="label">
          <StatusIcon tone={overdue ? 'warn' : 'ok'} />
          {overdue ? 'Fiche de sécurité à terminer et archiver' : 'Plongée en cours'}
        </span>
        <h2 id="resume-title">{d.site_nom || 'Site non renseigné'}</h2>
        <p>
          DP {d.dp_nom || '—'}
          {d.started_at ? `, mise à l'eau ${formatDateTime(d.started_at)}` : ''}
          {dives.length > 1 ? `. ${dives.length - 1} autre${dives.length > 2 ? 's' : ''} en cours.` : ''}
        </p>
      </div>
      <button type="button" className="btn primary lg" onClick={() => onResume(diveKey(d), 'fiche', 'execute')}>
        <Icon.Play />
        Reprendre le suivi
      </button>
    </section>
  );
}
