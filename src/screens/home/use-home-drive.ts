// Copie Drive de l'appareil, vue de l'accueil : autorisation et dépôts restants.

import type { Dive } from '../../domain/types.ts';
import type { ShowToast } from '../../components/toast.tsx';
import { errorMessage } from '../../api/errors.ts';
import { useState, useCallback } from 'react';
import { finalizePendingDrive } from '../archive/finalize-pending-drive.ts';
import { api } from '../../api/api.ts';
import { getCachedToken, getDriveToken, isGisAvailable } from '../../api/google-drive.ts';

export type DriveAuth = 'idle' | 'ok' | 'pending-explicit';

// Autorisation Drive demandée au clic « Nouvelle plongée » (jamais au
// chargement), seulement si la copie Drive est activée sur l'appareil.
export function useDriveAuth(
  online: boolean,
  onNew: () => unknown,
  driveEnabled: boolean,
): [DriveAuth, () => Promise<void>] {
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
export function usePendingDrive(showToast: ShowToast, reload: () => void) {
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
