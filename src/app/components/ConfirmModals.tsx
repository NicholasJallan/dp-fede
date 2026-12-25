// Confirmations du shell : déconnexion avec actions en attente, démarrage
// hors fenêtre ±4 h, infractions bloquantes, figer avant archivage.

import type { BlockingPal } from '../derive.ts';
import type { ConfirmStart } from '../hooks/use-dive-actions.ts';
import React from 'react';
import { ConfirmDialog, Dialog } from '../../components/dialog.tsx';
import { formatDateTime } from '../../components/format.ts';
import { StatusIcon } from '../../components/icons.tsx';

interface ConfirmLogoutModalProps {
  count: number;
  startedDives?: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmLogoutModal({ count, startedDives = 0, onCancel, onConfirm }: ConfirmLogoutModalProps) {
  return (
    <ConfirmDialog
      title="Actions non envoyées"
      icon="warn"
      tone="warn"
      danger
      confirmLabel="Effacer et se déconnecter"
      cancelLabel="Rester connecté"
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <p>
        <b className="num">{count}</b> action{count > 1 ? 's' : ''} n'{count > 1 ? 'ont' : 'a'} pas encore été envoyée
        {count > 1 ? 's' : ''} au serveur. Se déconnecter maintenant les efface de cet appareil.
      </p>
      {startedDives > 0 && (
        <p>
          {startedDives > 1
            ? `Sauf les ${startedDives} fiches de sécurité commencées : elles restent protégées ici et repartiront`
            : 'Sauf la fiche de sécurité commencée : elle reste protégée ici et repartira'}{' '}
          dès que vous vous reconnecterez avec ce compte sur cet appareil.
        </p>
      )}
    </ConfirmDialog>
  );
}

interface ConfirmStartModalProps {
  confirmStart: ConfirmStart;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmStartModal({ confirmStart, onCancel, onConfirm }: ConfirmStartModalProps) {
  const planned = confirmStart.dive.planned_at || confirmStart.dive.date_plongee;
  return (
    <ConfirmDialog
      title="Écart horaire important"
      icon="warn"
      tone="warn"
      confirmLabel="Démarrer cette plongée"
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <p>
        Cette plongée est prévue le <b>{formatDateTime(planned)}</b>, soit{' '}
        <b className="num">{confirmStart.diffH.toFixed(1)} h</b> d'écart avec l'heure actuelle.
      </p>
      <p>Vérifiez qu'il s'agit bien de la plongée à démarrer.</p>
    </ConfirmDialog>
  );
}

interface PalBlockingDialogProps {
  blockingPalSummary: BlockingPal[];
  onOverride: () => void;
  onClose: () => void;
}

// Infractions bloquantes au moment de quitter l'écran palanquées.
function PalBlockingDialog({ blockingPalSummary, onOverride, onClose }: PalBlockingDialogProps) {
  const n = blockingPalSummary.length;
  return (
    <Dialog
      title="Palanquées non conformes"
      icon="err"
      tone="err"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn danger" onClick={onOverride}>
            Continuer sous ma responsabilité
          </button>
          <button type="button" className="btn primary" onClick={onClose} data-autofocus="">
            Corriger les palanquées
          </button>
        </>
      }
    >
      <p>
        {n === 1 ? 'Une palanquée enfreint' : `${n} palanquées enfreignent`} le Code du sport. Passer outre engage la
        responsabilité personnelle du directeur de plongée.
      </p>
      {blockingPalSummary.map((s) => (
        <section key={s.id}>
          <h3 className="mb-3">{s.nom}</h3>
          <ul className="issue-list">
            {s.errs.map((e, i) => (
              <li key={i} className="issue err">
                <StatusIcon tone="err" />
                <span className="issue-text">{e.text}</span>
                {e.ref && <span className="issue-ref">Code du sport : {e.ref}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Dialog>
  );
}

interface StepConfirmModalProps {
  kind: string;
  blockingPalSummary: BlockingPal[];
  onOverride: () => void;
  onClose: () => void;
  onConfirm: () => void;
}

// kind : "pal_blocking" (infractions bloquantes) ou "confirm" (figer avant archivage).
export function StepConfirmModal({ kind, blockingPalSummary, onOverride, onClose, onConfirm }: StepConfirmModalProps) {
  if (kind === 'pal_blocking') {
    return <PalBlockingDialog blockingPalSummary={blockingPalSummary} onOverride={onOverride} onClose={onClose} />;
  }
  return (
    <ConfirmDialog
      title="Figer et archiver la plongée"
      confirmLabel="Figer et archiver"
      onCancel={onClose}
      onConfirm={onConfirm}
    >
      <p>Une fois figée, la plongée n'est plus modifiable : palanquées, heures, pressions et observations.</p>
      <p>Vérifiez que tout est complet et exact avant de continuer.</p>
    </ConfirmDialog>
  );
}
