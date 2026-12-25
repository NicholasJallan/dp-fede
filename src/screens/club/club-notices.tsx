// DP Assistant — Bandeaux « club » de l'accueil : compte rattaché à aucun
// club (club personnel jamais nommé), demandes d'adhésion en attente
// (responsable). Données : dernier GET /api/club (useClub).

import React from 'react';
import { Notice } from '../../components/components.tsx';
import { Icon } from '../../components/icons.tsx';
import { useClub } from '../../club/club-context.tsx';
import { isUnnamedClub } from '../../club/directory.ts';
import { driveProblem } from '../../club/drive-state.ts';

interface ClubHomeNoticesProps {
  onOpenClub: () => void;
}

export function ClubHomeNotices({ onOpenClub }: ClubHomeNoticesProps) {
  const club = useClub();
  const counts = club.info?.counts;
  const openButton = (label: string) => (
    <button type="button" className="btn" onClick={onOpenClub}>
      {label}
      <Icon.ChevronRight />
    </button>
  );
  if (club.club && isUnnamedClub(club.club) && (counts?.members ?? 1) <= 1) {
    return (
      <Notice tone="signal" title="Rattachez-vous à votre club" actions={openButton('Rejoindre ou créer un club')}>
        <p>
          Demandez à rejoindre votre club dans l'annuaire, ou créez-le : ses plongeurs, sites et plongées seront
          partagés avec ses membres.
        </p>
      </Notice>
    );
  }
  if (driveProblem(club.info?.drive) === 'access' && club.can('club.manage')) {
    return (
      <Notice tone="warn" title="Google Drive du club à relier de nouveau" actions={openButton('Ouvrir le club')}>
        <p>Google n'autorise plus le dépôt. Les fiches restent archivées et partiront dès que le Drive sera relié.</p>
      </Notice>
    );
  }
  const pending = counts?.join_requests || 0;
  if (pending > 0 && club.can('club.manage')) {
    return (
      <Notice
        tone="info"
        title={`${pending} demande${pending > 1 ? 's' : ''} d'adhésion en attente`}
        actions={openButton('Voir les demandes')}
      >
        <p>Acceptez-les en choisissant le rôle de chaque personne, ou refusez-les.</p>
      </Notice>
    );
  }
  return null;
}
