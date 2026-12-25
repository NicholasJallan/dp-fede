// DP Assistant — « Supprimer les données de cet appareil » : bouton +
// confirmation. Proposé partout où des données peuvent rester sur un
// appareil après le départ de l'utilisateur (session expirée, changement de
// compte Google, club quitté, écran de connexion) — appareil partagé, prêté
// ou club quitté.

import { errorMessage } from '../api/errors.ts';
import React, { useState } from 'react';
import { ConfirmDialog } from './dialog.tsx';
import { useAuth } from '../auth/auth-context.tsx';

interface DeviceDataPurgeButtonProps {
  className?: string;
  label?: string;
  onWipe?: () => Promise<void>;
}

export function DeviceDataPurgeButton({
  className = 'btn',
  label = 'Supprimer les données de cet appareil',
  onWipe,
}: DeviceDataPurgeButtonProps) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const wipe = onWipe || auth.wipeDevice;

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await wipe();
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <ConfirmDialog
          title="Supprimer les données de cet appareil ?"
          icon="warn"
          tone="warn"
          danger
          busy={busy}
          confirmLabel="Supprimer"
          cancelLabel="Annuler"
          onCancel={() => setOpen(false)}
          onConfirm={confirm}
        >
          <p>
            Plongées, annuaire, sites et actions pas encore envoyées au serveur seront effacés de cet appareil. Les
            données déjà enregistrées sur le serveur ne sont pas touchées.
          </p>
          <p>
            Exception : une fiche de sécurité commencée et pas encore envoyée reste protégée ici, sans être affichée,
            jusqu'à la reconnexion du compte qui l'a créée.
          </p>
          {error && <p role="alert">{error}</p>}
        </ConfirmDialog>
      )}
    </>
  );
}
