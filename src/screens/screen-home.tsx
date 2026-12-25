// DP Assistant — Accueil : plongée en cours, alertes de l'annuaire,
// plongées préparées et archivées du club courant.

import type { Dive } from '../domain/types.ts';
import type { LoadDive } from '../app/hooks/use-dive-actions.ts';
import React, { useState, useEffect, useMemo } from 'react';
import { errorMessage } from '../api/errors.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useOnline } from '../offline/use-online.tsx';
import { useToasts } from '../components/toast.tsx';
import { Notice } from '../components/ui.tsx';
import { ConfirmDialog } from '../components/dialog.tsx';
import { Icon } from '../components/icons.tsx';
import { formatDateTime } from '../components/format.ts';
import { DiveRow } from './home-parts.tsx';
import { usePersonalDriveCopy } from '../club/use-club-drive.ts';
import { useClub } from '../club/club-context.tsx';
import { useClubAlerts } from '../club/use-club-alerts.ts';
import { AlertsBanner } from './alerts/club-alerts.tsx';
import { ClubHomeNotices } from './club/club-notices.tsx';
import { useDives, diveKey, splitDives } from './home/use-dives.ts';
import { useDriveAuth, usePendingDrive } from './home/use-home-drive.ts';
import { HomeConsole, ResumeCard } from './home/home-console.tsx';
import { PendingDriveNotice, DiveSection } from './home/home-sections.tsx';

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
