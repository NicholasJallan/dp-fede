// DP Assistant — Accueil : plongée en cours, alertes de l'annuaire,
// plongées préparées et archivées du club courant.

import { errorMessage } from '../api/errors.ts';
import type { Dive } from '../domain/types.ts';
import type { Role, User } from '../api/types.ts';
import type { ReactNode } from 'react';
import type { LoadDive } from '../app/hooks/use-dive-actions.ts';
import type { ShowToast } from '../components/toast.tsx';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../auth/auth-context.tsx';
import { useOnline } from '../offline/use-online.tsx';
import { useToasts } from '../components/toast.tsx';
import { Notice } from '../components/ui.tsx';
import { ConfirmDialog } from '../components/dialog.tsx';
import { Icon, StatusIcon } from '../components/icons.tsx';
import { formatDate, formatDateLong, formatDateTime } from '../components/format.ts';
import { finalizePendingDrive } from './screen-archive.tsx';
import { DiveRow, DiveListSkeleton, useNow } from './home-parts.tsx';
import { api } from '../api/api.ts';
import { getCachedToken, getDriveToken, isGisAvailable } from '../api/google-drive.ts';
import { usePersonalDriveCopy } from '../club/use-club-drive.ts';
import { isOverdue } from '../offline/dive-safety.ts';
import { useClub } from '../club/club-context.tsx';
import { useClubAlerts } from '../club/use-club-alerts.ts';
import { roleLabel } from '../club/permissions.ts';
import { AlertsBanner } from './alerts/club-alerts.tsx';
import { ClubHomeNotices } from './club/club-notices.tsx';

const diveKey = (d: Dive) => d.client_uuid || d.id;

type DivesByStatus = Record<'inProgress' | 'prepared' | 'archived', Dive[]>;

// Répartition des plongées par statut, triées pour le terrain.
function splitDives(dives: Dive[] | null): DivesByStatus {
  if (!dives) return { inProgress: [], prepared: [], archived: [] };
  const by = (k: 'started_at' | 'date_plongee') => (a: Dive, b: Dive) => (a[k] || '').localeCompare(b[k] || '');
  return {
    inProgress: dives.filter((d) => d.status === 'in_progress').sort((a, b) => by('started_at')(b, a)),
    prepared: dives
      .filter((d) => d.status === 'prepared')
      .sort((a, b) => {
        const cmp = (a.planned_at || a.date_plongee || '').localeCompare(b.planned_at || b.date_plongee || '');
        return cmp !== 0 ? cmp : (a.dp_nom || '').localeCompare(b.dp_nom || '');
      }),
    archived: dives.filter((d) => !d.status || d.status === 'archived').sort((a, b) => by('date_plongee')(b, a)),
  };
}

type DriveAuth = 'idle' | 'ok' | 'pending-explicit';

interface HomeConsoleProps {
  user: User | null | undefined;
  driveAuth: DriveAuth;
  onNew: () => void;
  canWrite: boolean;
  role: Role | null;
}

function HomeConsole({ user, driveAuth, onNew, canWrite, role }: HomeConsoleProps) {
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

function ResumeCard({ dives, onResume }: ResumeCardProps) {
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

interface PendingDriveNoticeProps {
  count: number;
  online: boolean;
  finalizing: boolean;
  message: string;
  onFinalize: () => void;
  onDisable: () => void;
}

function PendingDriveNotice({ count, online, finalizing, message, onFinalize, onDisable }: PendingDriveNoticeProps) {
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

function DiveSection({ id, title, count, loading, empty, children }: DiveSectionProps) {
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

// Autorisation Drive demandée au clic « Nouvelle plongée » (jamais au
// chargement), seulement si la copie Drive est activée sur l'appareil.
function useDriveAuth(online: boolean, onNew: () => unknown, driveEnabled: boolean): [DriveAuth, () => Promise<void>] {
  const [driveAuth, setDriveAuth] = useState<DriveAuth>(() => (getCachedToken() ? 'ok' : 'idle'));
  const handleNew = useCallback(async () => {
    if (!driveEnabled || !online || !isGisAvailable()) {
      onNew();
      return;
    }
    if (getCachedToken()) {
      setDriveAuth('ok');
      onNew();
      return;
    }
    setDriveAuth('pending-explicit');
    try {
      await getDriveToken({ explicit: false, timeoutMs: 15000 });
      setDriveAuth('ok');
    } catch {
      // Refus, délai dépassé ou fenêtre bloquée : l'archivage se fera plus tard.
      setDriveAuth('idle');
    } finally {
      onNew();
    }
  }, [online, onNew, driveEnabled]);
  return [driveAuth, handleNew];
}

// Plongées archivées hors ligne dont le dépôt Drive reste à produire.
function usePendingDrive(showToast: ShowToast, reload: () => void) {
  const [pendingDrive, setPendingDrive] = useState<Dive[]>([]);
  const [finalizing, setFinalizing] = useState(false);
  const [message, setMessage] = useState('');

  const refreshPending = useCallback(async () => {
    setPendingDrive(await api.dives.pendingDrive());
  }, []);

  const finalizeAll = useCallback(async () => {
    if (finalizing) return;
    setFinalizing(true);
    setMessage('');
    let ok = 0;
    for (const [i, archive] of pendingDrive.entries()) {
      const label = `${i + 1}/${pendingDrive.length} ${archive.site_nom || 'plongée'}`;
      try {
        setMessage(label);
        await finalizePendingDrive(archive, (step) => setMessage(`${label} : ${step}`));
        ok++;
      } catch (err) {
        showToast({ tone: 'err', title: 'Dépôt Google Drive impossible', body: errorMessage(err) });
        break;
      }
    }
    setFinalizing(false);
    setMessage('');
    if (ok > 0)
      showToast({
        tone: 'ok',
        title: 'Déposé sur Google Drive',
        body: `${ok} plongée${ok > 1 ? 's' : ''} déposée${ok > 1 ? 's' : ''}.`,
      });
    refreshPending();
    reload();
  }, [pendingDrive, finalizing, showToast, refreshPending, reload]);

  return { pendingDrive, finalizing, message, refreshPending, finalizeAll };
}

// Un rafraîchissement raté (dp:syncDone, réseau) garde la liste affichée ;
// seule la réponse du dernier appel est retenue (appels concurrents).
function useDives() {
  const [dives, setDives] = useState<Dive[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const lastCall = useRef(0);
  const loadDives = useCallback(async () => {
    const call = ++lastCall.current;
    try {
      const rows = await api.dives.list();
      if (call !== lastCall.current) return;
      setDives(rows);
      setLoadError('');
    } catch (err) {
      if (call !== lastCall.current) return;
      setDives((prev) => prev ?? []);
      setLoadError(errorMessage(err));
    }
  }, []);
  return { dives, loadError, loadDives };
}

interface ScreenHomeProps {
  onNew: () => unknown;
  onLoadDive: LoadDive;
  onStartExecution: (dive: Dive) => void;
  onDeleteDive: (id: string) => Promise<void>;
  onClone: (id: string) => Promise<void>;
  onCloneH3: (id: string) => Promise<void>;
  onNavigate: (screen: string) => void;
}

function ScreenHome({
  onNew,
  onLoadDive,
  onStartExecution,
  onDeleteDive,
  onClone,
  onCloneH3,
  onNavigate,
}: ScreenHomeProps) {
  const online = useOnline();
  const { user } = useAuth();
  const club = useClub();
  const alerts = useClubAlerts();
  const canWrite = club.can('dives.write');
  const { showToast } = useToasts();
  const { dives, loadError, loadDives } = useDives();
  const [driveEnabled, setDriveEnabled] = usePersonalDriveCopy();
  const [driveAuth, handleNew] = useDriveAuth(online, onNew, driveEnabled);
  const drive = usePendingDrive(showToast, loadDives);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Dive | null>(null);
  const { refreshPending } = drive;

  useEffect(() => {
    loadDives();
    refreshPending();
    const onChange = () => {
      loadDives();
      refreshPending();
    };
    window.addEventListener('dp:dataChanged', onChange);
    window.addEventListener('dp:syncDone', onChange);
    return () => {
      window.removeEventListener('dp:dataChanged', onChange);
      window.removeEventListener('dp:syncDone', onChange);
    };
  }, [loadDives, refreshPending]);

  const run = (id: string, fn: () => Promise<void>, errTitle: string) => async () => {
    setBusyId(id);
    try {
      await fn();
    } catch (err) {
      showToast({ tone: 'err', title: errTitle, body: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    const d = toDelete;
    if (!d) return;
    setToDelete(null);
    await run(diveKey(d), () => onDeleteDive(diveKey(d)), 'Suppression impossible')();
  };

  const { inProgress, prepared, archived } = useMemo(() => splitDives(dives), [dives]);
  const loading = dives === null;
  // La 1re plongée en cours est dans la carte « Reprendre » (rôles qui écrivent).
  const otherLive = canWrite ? inProgress.slice(1) : inProgress;

  return (
    <div>
      <HomeConsole user={user} driveAuth={driveAuth} onNew={handleNew} canWrite={canWrite} role={club.role} />

      {inProgress.length > 0 && canWrite && <ResumeCard dives={inProgress} onResume={onLoadDive} />}

      <ClubHomeNotices onOpenClub={() => onNavigate('club')} />

      <AlertsBanner data={alerts.data} onOpen={() => onNavigate('admin-divers')} />

      {driveEnabled && drive.pendingDrive.length > 0 && (
        <PendingDriveNotice
          count={drive.pendingDrive.length}
          online={online}
          finalizing={drive.finalizing}
          onDisable={() => setDriveEnabled(false)}
          message={drive.message}
          onFinalize={drive.finalizeAll}
        />
      )}

      {loadError && !online && (
        <Notice tone="info" title="Hors ligne">
          Liste issue de cet appareil. Elle se mettra à jour au retour du réseau.
        </Notice>
      )}

      {otherLive.length > 0 && (
        <DiveSection
          id="sec-progress"
          title={canWrite ? 'Autres plongées en cours' : 'Plongées en cours'}
          count={otherLive.length}
          loading={loading}
          empty={null}
        >
          {otherLive.map((d) => (
            <DiveRow
              key={diveKey(d)}
              dive={d}
              live
              actions={
                canWrite && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => onLoadDive(diveKey(d), 'fiche', 'execute')}
                  >
                    <Icon.Play />
                    Reprendre
                  </button>
                )
              }
            />
          ))}
        </DiveSection>
      )}

      <DiveSection
        id="sec-prepared"
        title="Préparées"
        count={prepared.length}
        loading={loading}
        empty={
          <div className="empty-state">
            <b>Aucune plongée préparée</b>
            <span>
              Créez une plongée avec « Nouvelle plongée » : profil, palanquées, puis check-list de préparation.
            </span>
          </div>
        }
      >
        {prepared.map((d) => {
          const id = diveKey(d);
          const busy = busyId === id;
          return (
            <DiveRow
              key={id}
              dive={d}
              actions={
                canWrite && (
                  <>
                    <button type="button" className="btn primary" onClick={() => onStartExecution(d)}>
                      <Icon.Play />
                      Démarrer
                    </button>
                    <button type="button" className="btn" onClick={() => onLoadDive(id, 'profil', 'prepare')}>
                      <Icon.Edit />
                      Modifier
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      title="Copie identique, 3 heures plus tard (météo à refaire)"
                      onClick={run(id, () => onCloneH3(id), 'Duplication impossible')}
                    >
                      <Icon.Copy />
                      Dupliquer +3 h
                    </button>
                    <button
                      type="button"
                      className="btn danger icon"
                      disabled={busy}
                      aria-label={`Supprimer la plongée ${d.site_nom || ''}`}
                      onClick={() => setToDelete(d)}
                    >
                      <Icon.Trash />
                    </button>
                  </>
                )
              }
            />
          );
        })}
      </DiveSection>

      <DiveSection
        id="sec-archived"
        title="Archivées"
        count={archived.length}
        loading={loading}
        empty={
          <div className="empty-state">
            <b>Aucune plongée archivée</b>
            <span>Les plongées terminées et archivées apparaîtront ici.</span>
          </div>
        }
      >
        {archived.map((d) => {
          const id = d.id || d.client_uuid || '';
          return (
            <DiveRow
              key={diveKey(d)}
              dive={d}
              archived
              actions={
                <>
                  {d.drive_link && (
                    <a className="btn" href={d.drive_link} target="_blank" rel="noopener noreferrer">
                      <Icon.External />
                      Drive
                    </a>
                  )}
                  {canWrite && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busyId !== null}
                      title="Nouvelle plongée sur ce modèle, dans 3 heures"
                      onClick={run(id, () => onClone(id), 'Duplication impossible')}
                    >
                      <Icon.Copy />
                      Réutiliser
                    </button>
                  )}
                </>
              }
            />
          );
        })}
      </DiveSection>

      {toDelete && (
        <ConfirmDialog
          title="Supprimer la plongée préparée ?"
          danger
          confirmLabel="Supprimer"
          onCancel={() => setToDelete(null)}
          onConfirm={confirmDelete}
        >
          <p>
            <b>{toDelete.site_nom || 'Site non renseigné'}</b>,{' '}
            {formatDateTime(toDelete.planned_at || toDelete.date_plongee)}.
          </p>
          <p>La préparation (profil, palanquées, check-list) sera supprimée.</p>
        </ConfirmDialog>
      )}

      <p className="disclaimer">
        Outil d'aide à la décision. Il ne remplace ni la responsabilité personnelle du directeur de plongée, ni la
        lecture du Code du sport (art. A322-71 à A322-101) et des textes fédéraux en vigueur.
      </p>
    </div>
  );
}

export { ScreenHome };
