// Bandeaux de sûreté des fiches : enregistrement local impossible, et choix du
// DP quand deux appareils ont modifié la même plongée.

import { errorMessage } from '../../api/errors.ts';
import React, { useEffect, useState } from 'react';
import { StatusIcon } from '../../components/icons.tsx';
import { useToasts } from '../../components/toast.tsx';
import { api } from '../../api/api.ts';
import { offlineStore } from '../../offline/offline-store.ts';
import { outbox } from '../../offline/outbox.ts';
import { sync } from '../../offline/sync.ts';
import { keepLocalVersion, takeServerVersion } from '../../offline/dive-conflicts.ts';

/** Reste affiché tant que la dernière saisie n'est enregistrée nulle part. */
export function SaveFailureBanner() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const onState = (e: WindowEventMap['dp:saveState']) => setFailed(!e.detail.ok);
    window.addEventListener('dp:saveState', onState);
    return () => window.removeEventListener('dp:saveState', onState);
  }, []);
  if (!failed) return null;
  return (
    <div className="banner signal" role="alert">
      <StatusIcon tone="err" />
      <div className="banner-text">
        Saisie non enregistrée sur cet appareil
        <small>
          Gardez cette page ouverte et notez les heures sur papier. Un nouvel essai a lieu toutes les 5 secondes ;
          libérer de la place sur l'appareil peut suffire.
        </small>
      </div>
    </div>
  );
}

interface DiveConflictBannerProps {
  diveId: string;
  online: boolean;
}

export function DiveConflictBanner({ diveId, online }: DiveConflictBannerProps) {
  const { showToast } = useToasts();
  const [busy, setBusy] = useState(false);
  const choose = (action: typeof keepLocalVersion, title: string) => async () => {
    setBusy(true);
    try {
      await action(diveId, { store: offlineStore, outbox, api });
      sync.trigger('conflict-choice');
      showToast({ tone: 'ok', title });
    } catch (err) {
      showToast({ tone: 'err', title: 'Choix non appliqué', body: `${errorMessage(err)} Rien n'a été effacé.` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="banner signal" role="alert">
      <StatusIcon tone="warn" />
      <div className="banner-text">
        Plongée modifiée aussi sur un autre appareil
        <small>
          Votre saisie est gardée ici mais n'est plus envoyée. Choisissez la version à conserver ; l'autre reste dans le
          journal du serveur.
          {!online && ' Le choix demande internet.'}
        </small>
      </div>
      <button
        type="button"
        className="btn"
        disabled={busy || !online}
        onClick={choose(keepLocalVersion, 'Version de cet appareil conservée')}
      >
        Garder ma version
      </button>
      <button
        type="button"
        className="btn"
        disabled={busy || !online}
        onClick={choose(takeServerVersion, "Version de l'autre appareil reprise")}
      >
        Prendre l'autre version
      </button>
    </div>
  );
}
