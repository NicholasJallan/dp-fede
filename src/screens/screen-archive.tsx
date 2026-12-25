// DP Assistant — Étape 5 : archiver la plongée.
//
// L'archivage ne dépend jamais de Google Drive : la plongée passe en
// « archived » par l'outbox (hors ligne compris) et le SERVEUR génère et
// conserve la fiche de sécurité et la check-list en PDF (A322-72, un an).
// « Archivée » n'est affiché qu'après confirmation du serveur
// (useArchiveConfirmation) ; sinon « en attente de synchronisation », ou
// refus avec son motif et Réessayer.
// La copie dans Google Drive est facultative (préférence de l'appareil,
// src/api/drive-preference.ts) et faite après la confirmation ; un échec
// ne remet jamais l'archive en cause (reprise depuis ici ou l'accueil).

import type { ScreenArchiveProps } from './archive/archive-payload.ts';
import React, { useEffect } from 'react';
import { useOnline } from '../offline/use-online.tsx';
import { Notice } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { formatDateTime } from '../components/format.ts';
import { useClubDrive, usePersonalDriveCopy } from '../club/use-club-drive.ts';
import { ClubDriveDeposit } from './archive/club-drive-deposit.tsx';
import { useArchiveConfirmation } from './archive/use-archive-confirmation.ts';
import { DiveDocuments } from './archives/dive-documents.tsx';
import { useArchiveFlow, useAlreadyArchived } from './archive/use-archive-flow.ts';
import { useDriveCopy, DriveCopyCard } from './archive/drive-copy.tsx';
import { ConfirmationNotice } from './archive/confirmation-notice.tsx';
import { activeMembers } from '../domain/index.ts';
import { buildFilename } from './archive/archive-payload.ts';

function ScreenArchive(props: ScreenArchiveProps) {
  const { answers, palanquees, abandons, onStartNew, onBackToDive, diveId } = props;
  const online = useOnline();
  const flow = useArchiveFlow(props);
  const already = useAlreadyArchived(diveId);
  const recorded = already.archived || flow.status === 'queued';
  const conf = useArchiveConfirmation(diveId, recorded);
  const confirmed = conf.state === 'confirmed';
  const [driveEnabled, setDriveEnabled] = usePersonalDriveCopy();
  const clubDrive = useClubDrive();
  const copy = useDriveCopy({ diveId, confirmed, existingLink: conf.driveLink, enabled: driveEnabled, online });

  // Archivage automatique à l'arrivée (l'étape 4 a demandé confirmation),
  // en ligne comme hors ligne : l'outbox enverra au retour du réseau.
  useEffect(() => {
    if (!already.checked || already.archived) return;
    if (flow.status === 'idle') flow.archive();
  }, [already.checked]); // eslint-disable-line react-hooks/exhaustive-deps

  const inscrits = palanquees.reduce((n, p) => n + (p.membres || []).length, 0);
  const plongeurs = palanquees.reduce((n, p) => n + activeMembers(p, abandons).length, 0);

  return (
    <div>
      <div className="page-head">
        <p className="step-tag">
          <span className="num">5</span>Archivage
        </p>
        <h1>Archiver la plongée</h1>
        <p>
          La fiche de sécurité et la check-list sont archivées en PDF par le serveur du club et conservées un an
          {clubDrive?.linked
            ? ', puis déposées dans le Google Drive du club.'
            : '. Une copie dans votre Google Drive est possible en complément.'}
        </p>
      </div>

      <section className="card" aria-labelledby="archive-state">
        <div className="card-head">
          <h2 id="archive-state">État de l'archivage</h2>
        </div>
        <div className="card-body stack">
          {flow.status === 'saving' && (
            <p className="doc-status" role="status">
              <span className="spin" aria-hidden="true">
                <Icon.Refresh />
              </span>
              Enregistrement de l'archive…
            </p>
          )}
          {flow.status === 'error' && (
            <Notice
              tone="warn"
              live
              title="Archivage interrompu"
              actions={
                <button type="button" className="btn primary" onClick={flow.archive}>
                  <Icon.Refresh />
                  Réessayer
                </button>
              }
            >
              <p>{flow.error}</p>
            </Notice>
          )}
          {recorded && (
            <ConfirmationNotice
              conf={conf}
              onRearchive={flow.archive}
              onStartNew={onStartNew}
              onBackToDive={onBackToDive}
            />
          )}
        </div>
      </section>

      {confirmed && diveId && <DiveDocuments dive={{ id: diveId, client_uuid: diveId, documents_status: 'pending' }} />}

      {clubDrive?.linked && diveId ? (
        <ClubDriveDeposit diveId={diveId} confirmed={confirmed} online={online} />
      ) : (
        <DriveCopyCard
          copy={copy}
          enabled={driveEnabled}
          setEnabled={setDriveEnabled}
          confirmed={confirmed}
          online={online}
        />
      )}

      <section className="card" aria-labelledby="archive-files">
        <div className="card-head">
          <h2 id="archive-files">Contenu de l'archive</h2>
        </div>
        <div className="card-body">
          <div className="kv-rows">
            <div>
              <span className="k">Fiche de sécurité</span>
              <span className="v num wrap-anywhere">{buildFilename(answers, 'fiche-securite')}</span>
            </div>
            <div>
              <span className="k">Check-list</span>
              <span className="v num wrap-anywhere">{buildFilename(answers, 'checklist')}</span>
            </div>
            <div>
              <span className="k">Site</span>
              <span className="v">{answers.site_nom || answers.site || '—'}</span>
            </div>
            <div>
              <span className="k">Date</span>
              <span className="v">{formatDateTime(answers.date)}</span>
            </div>
            <div>
              <span className="k">DP</span>
              <span className="v">
                {answers.dp_nom || '—'} ({answers.dp_qual || '—'})
              </span>
            </div>
            <div>
              <span className="k">Palanquées</span>
              <span className="v">
                {palanquees.length} palanquée{palanquees.length > 1 ? 's' : ''}, {plongeurs} plongeur
                {plongeurs > 1 ? 's' : ''}
                {inscrits > plongeurs && `, ${inscrits - plongeurs} n'ayant pas plongé`}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export { ScreenArchive };
