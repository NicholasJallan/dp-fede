// DP Assistant — Google Drive du club : relié une fois par un responsable, il
// reçoit ensuite chaque fiche archivée (déposée par le serveur).

import React, { useState } from 'react';
import { Alert, Notice } from '../../components/components.jsx';
import { ConfirmDialog } from '../../components/dialog.jsx';
import { Icon, StatusIcon } from '../../components/icons.jsx';
import { formatDate } from '../../components/format.js';
import { api } from '../../api/api.js';
import { requestDriveCode } from '../../api/google-drive.js';
import { describeApiError } from '../../club/permissions.js';
import { driveProblem } from '../../club/drive-state.js';

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function DriveSummary({ drive }) {
  return (
    <>
      <p className="doc-status" role="status">
        <StatusIcon tone={driveProblem(drive) ? 'warn' : 'ok'} />
        Relié{drive.account ? ` au compte ${drive.account}` : ''}
        {drive.linked_at ? ` depuis le ${formatDate(drive.linked_at)}` : ''}.
      </p>
      <p className="small">
        {plural(drive.done, 'plongée déposée', 'plongées déposées')}
        {drive.pending > 0 ? `, ${drive.pending} en attente` : ''}. Dossier « dp-fede » du Drive.
      </p>
    </>
  );
}

function DriveProblemNotice({ drive, canManage }) {
  const problem = driveProblem(drive);
  if (!problem) return null;
  return (
    <Notice
      tone="warn"
      title={problem === 'access' ? "Google n'autorise plus le dépôt" : 'Des dépôts échouent et sont réessayés'}
    >
      <p>
        {problem === 'access'
          ? canManage
            ? 'Reliez de nouveau le Drive : les fiches en attente partiront aussitôt.'
            : 'Un responsable du club doit relier de nouveau le Drive.'
          : 'Aucune fiche n’est perdue : les PDF restent archivés sur le serveur.'}
      </p>
      {drive.error && <p className="small">Détail : {drive.error}</p>}
    </Notice>
  );
}

function useDriveActions(onChanged) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn, action) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(err.status ? describeApiError(err, action) : err.message);
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    error,
    link: () => run(async () => api.club.drive.link(await requestDriveCode()), 'relier le Drive'),
    retry: () => run(() => api.club.drive.retry(), 'relancer les dépôts'),
    unlink: () => run(() => api.club.drive.unlink(), 'délier le Drive'),
  };
}

export function ClubDriveCard({ drive, canManage, online, onChanged }) {
  const actions = useDriveActions(onChanged);
  const [confirming, setConfirming] = useState(false);
  if (!drive || (!drive.linked && (!canManage || !drive.configured))) return null;
  const disabled = actions.busy || !online;
  const broken = driveProblem(drive) === 'access';
  return (
    <section className="card" aria-labelledby="club-drive">
      <div className="card-head">
        <h2 id="club-drive">Google Drive du club</h2>
      </div>
      <div className="card-body stack">
        {drive.linked ? (
          <DriveSummary drive={drive} />
        ) : (
          <p>
            Reliez une fois un Google Drive : le serveur y déposera chaque fiche de sécurité et check-list archivées,
            même si l'appareil du DP est éteint. L'application ne voit que les fichiers qu'elle y crée. Préférez le
            compte Google du club à un compte personnel.
          </p>
        )}
        <DriveProblemNotice drive={drive} canManage={canManage} />
        {actions.error && <Alert tone="err">{actions.error}</Alert>}
        {canManage && (
          <div className="row">
            {(!drive.linked || broken) && (
              <button type="button" className="btn primary" disabled={disabled} onClick={actions.link}>
                <Icon.External />
                {drive.linked ? 'Relier de nouveau' : 'Relier un Google Drive'}
              </button>
            )}
            {drive.linked && !broken && drive.pending > 0 && (
              <button type="button" className="btn" disabled={disabled} onClick={actions.retry}>
                <Icon.Refresh />
                Relancer maintenant
              </button>
            )}
            {drive.linked && (
              <button type="button" className="btn ghost" disabled={disabled} onClick={() => setConfirming(true)}>
                Délier
              </button>
            )}
          </div>
        )}
      </div>
      {confirming && (
        <ConfirmDialog
          title="Délier le Google Drive ?"
          confirmLabel="Délier"
          onConfirm={() => {
            setConfirming(false);
            actions.unlink();
          }}
          onCancel={() => setConfirming(false)}
        >
          <p>
            Les prochaines fiches ne seront plus déposées. Celles qui y sont déjà restent dans le Drive, et tous les PDF
            restent archivés par le club.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
