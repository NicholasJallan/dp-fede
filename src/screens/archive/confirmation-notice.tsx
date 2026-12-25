// État de l'archivage : confirmé par le serveur, en attente ou refusé.

import type { ArchiveConfirmation } from './use-archive-confirmation.ts';
import React from 'react';
import { Notice } from '../../components/ui.tsx';
import { Icon } from '../../components/icons.tsx';

interface ConfirmationNoticeProps {
  conf: ArchiveConfirmation;
  onRearchive: () => void;
  onStartNew: () => void;
  onBackToDive: () => Promise<boolean>;
}

export function ConfirmationNotice({ conf, onRearchive, onStartNew, onBackToDive }: ConfirmationNoticeProps) {
  const newDive = (
    <button type="button" className="btn primary" onClick={onStartNew}>
      <Icon.Plus />
      Nouvelle plongée
    </button>
  );
  switch (conf.state) {
    case 'confirmed':
      return (
        <Notice tone="ok" live title="Plongée archivée, confirmée par le serveur" actions={newDive}>
          <p>
            La fiche de sécurité et la check-list sont archivées en PDF par le club (conservation d'un an, art.
            A322-72).
          </p>
          {!!conf.ecarts?.length && (
            <>
              <p>
                <b>Écarts aux règles inscrits sur la fiche :</b>
              </p>
              <ul>
                {conf.ecarts.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </>
          )}
        </Notice>
      );
    case 'review':
      return (
        <Notice
          tone="err"
          live
          title="Archivage refusé par le serveur"
          actions={
            <>
              <button type="button" className="btn primary" onClick={conf.retry}>
                <Icon.Refresh />
                Réessayer
              </button>
              {onBackToDive && (
                <button type="button" className="btn" onClick={onBackToDive}>
                  Revenir à la plongée pour corriger
                </button>
              )}
              {newDive}
            </>
          }
        >
          <p>
            <b>Motif :</b> {conf.error}
          </p>
          <p>La plongée reste sur cet appareil. Revenez à la plongée pour la corriger, puis archivez-la de nouveau.</p>
        </Notice>
      );
    case 'rejected':
      return (
        <Notice
          tone="err"
          live
          title="Archivage non enregistré"
          actions={
            <button type="button" className="btn primary" onClick={onRearchive}>
              <Icon.Refresh />
              Relancer l'archivage
            </button>
          }
        >
          <p>{conf.error}</p>
        </Notice>
      );
    case 'offline':
      return (
        <Notice tone="warn" live title="Hors ligne : archivage en attente de synchronisation" actions={newDive}>
          <p>
            L'archive est enregistrée sur cet appareil et partira au retour du réseau ; le serveur produira alors les
            PDF.
          </p>
        </Notice>
      );
    default:
      return (
        <Notice tone="info" live title="Archivage en attente de synchronisation" actions={newDive}>
          <p>Envoi au serveur en cours. Cette page se met à jour dès sa confirmation.</p>
          {conf.error && <p className="small">Dernière erreur : {conf.error}</p>}
        </Notice>
      );
  }
}
