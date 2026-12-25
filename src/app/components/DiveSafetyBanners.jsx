// Bandeaux de sûreté des fiches : enregistrement local impossible, et choix du
// DP quand deux appareils ont modifié la même plongée.

import React, { useEffect, useState } from 'react';
import { StatusIcon } from '../../components/icons.jsx';
import { useToasts } from '../../components/toast.jsx';
import { api } from '../../api/api.js';
import { offlineStore } from '../../offline/offline-store.js';
import { outbox } from '../../offline/outbox.js';
import { sync } from '../../offline/sync.js';
import { keepLocalVersion, takeServerVersion } from '../../offline/dive-conflicts.js';

/** Reste affiché tant que la dernière saisie n'est enregistrée nulle part. */
export function SaveFailureBanner() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const onState = (e) => setFailed(!e.detail.ok);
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

export function DiveConflictBanner({ diveId, online }) {
  const { showToast } = useToasts();
  const [busy, setBusy] = useState(false);
  const choose = (action, title) => async () => {
    setBusy(true);
    try {
      await action(diveId, { store: offlineStore, outbox, api });
      sync.trigger('conflict-choice');
      showToast({ tone: 'ok', title });
    } catch (err) {
      showToast({ tone: 'err', title: 'Choix non appliqué', body: `${err.message} Rien n'a été effacé.` });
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
