// Copie facultative d'une plongée archivée dans le Drive de l'appareil.

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { errorMessage } from '../../api/errors.ts';
import { offlineStore } from '../../offline/offline-store.ts';
import { Notice } from '../../components/ui.tsx';
import { Icon, StatusIcon } from '../../components/icons.tsx';
import { finalizePendingDrive } from './finalize-pending-drive.ts';

// Copie Drive d'une plongée archivée (confirmée par le serveur) : automatique
// une fois si la préférence est active, sinon à la demande.
interface DriveCopy {
  status: 'idle' | 'running' | 'done' | 'error';
  step: string;
  link: string;
  error: string;
}

export function useDriveCopy({
  diveId,
  confirmed,
  existingLink,
  enabled,
  online,
}: {
  diveId: string | null;
  confirmed: boolean;
  existingLink: string | undefined;
  enabled: boolean;
  online: boolean;
}) {
  const [copy, setCopy] = useState<DriveCopy>({ status: 'idle', step: '', link: '', error: '' });
  const run = useCallback(async () => {
    setCopy({ status: 'running', step: 'préparation', link: '', error: '' });
    try {
      const record = diveId ? await offlineStore.get('dives', diveId) : null;
      if (!record) throw new Error("Archive introuvable sur cet appareil : déposez-la depuis l'historique.");
      const link = await finalizePendingDrive(record, (step) => setCopy((c) => ({ ...c, step })));
      setCopy({ status: 'done', step: '', link, error: '' });
    } catch (err) {
      setCopy({ status: 'error', step: '', link: '', error: errorMessage(err) });
    }
  }, [diveId]);
  const tried = useRef(false);
  useEffect(() => {
    if (!confirmed || existingLink || !enabled || !online || tried.current) return;
    tried.current = true;
    run();
  }, [confirmed, existingLink, enabled, online, run]);
  return { ...copy, link: copy.link || existingLink || '', run };
}

interface DriveCopyCardProps {
  copy: DriveCopy & { run: () => Promise<void> };
  enabled: boolean;
  setEnabled: (on: boolean) => void;
  confirmed: boolean;
  online: boolean;
}

export function DriveCopyCard({ copy, enabled, setEnabled, confirmed, online }: DriveCopyCardProps) {
  return (
    <section className="card" aria-labelledby="archive-drive">
      <div className="card-head">
        <h2 id="archive-drive">Copie dans Google Drive</h2>
        <span className="hint">Facultatif</span>
      </div>
      <div className="card-body stack">
        <label className={`qualif-toggle ${enabled ? 'on' : ''}`}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Déposer automatiquement une copie dans mon Google Drive (dossier dp-fede, sur cet appareil)
        </label>
        {copy.link && (
          <p className="doc-status" role="status">
            <StatusIcon tone="ok" />
            Copie déposée dans Google Drive.{' '}
            <a className="btn" href={copy.link} target="_blank" rel="noopener noreferrer">
              <Icon.External />
              Ouvrir la fiche
            </a>
          </p>
        )}
        {copy.status === 'running' && (
          <p className="doc-status" role="status">
            <span className="spin" aria-hidden="true">
              <Icon.Refresh />
            </span>
            Copie en cours : {copy.step}…
          </p>
        )}
        {copy.status === 'error' && (
          <Notice
            tone="info"
            live
            title="Copie Google Drive non effectuée"
            actions={
              <button type="button" className="btn" onClick={copy.run} disabled={!online}>
                <Icon.Refresh />
                Réessayer la copie
              </button>
            }
          >
            <p>{copy.error}</p>
            <p className="small">
              L'archive du club n'est pas concernée. La copie peut aussi être faite plus tard depuis l'accueil.
            </p>
          </Notice>
        )}
        {!copy.link && copy.status === 'idle' && (
          <div className="row">
            <button type="button" className="btn" onClick={copy.run} disabled={!confirmed || !online}>
              <Icon.Upload />
              Déposer une copie maintenant
            </button>
            {!confirmed && (
              <span className="small muted">Disponible une fois l'archivage confirmé par le serveur.</span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
