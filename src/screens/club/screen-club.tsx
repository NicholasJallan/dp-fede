// DP Assistant — Écran « Club » : club courant, membres et rôles,
// invitations et demandes d'adhésion, changement de club, annuaire des clubs
// (rejoindre / créer), départ / suppression.
//
// Droits (docs/api-club.md) : tout membre consulte ; le responsable
// (club.manage) modifie les informations, gère membres et invitations.

import { errorMessage } from '../../api/errors.ts';
import type { ClubCounts, ClubFields, ClubInfo, Invitation, Member, Membership, Role } from '../../api/types.ts';
import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/auth-context.tsx';
import { useClub } from '../../club/club-context.tsx';
import { useOnline } from '../../offline/use-online.tsx';
import { useToasts } from '../../components/toast.tsx';
import { Alert, Notice, Pill } from '../../components/components.tsx';
import { Icon, StatusIcon } from '../../components/icons.tsx';
import { api } from '../../api/api.ts';
import { ROLE_HINTS, describeApiError, roleLabel } from '../../club/permissions.ts';
import { ClubInfoCard } from './club-info.tsx';
import { ClubMembersCard } from './club-members.tsx';
import { ClubInvitationsCard } from './club-invitations.tsx';
import { ClubSwitcherCard, useMemberships } from './club-switcher.tsx';
import { ClubDriveCard } from './club-drive.tsx';
import { ClubDangerZone } from './club-danger-zone.tsx';
import { ClubJoinCard, useClubDirectory } from './club-directory.tsx';
import { ClubCreateCard } from './club-create.tsx';
import { ClubJoinRequestsCard, useJoinRequests } from './club-join-requests.tsx';
import { isUnnamedClub } from '../../club/directory.ts';

function useMembers(online: boolean, clubId: string | null | undefined) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      const res = await api.club.members();
      setMembers(res?.members || []);
      setInvitations(res?.invitations || []);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (online) load();
    else setLoading(false);
  }, [online, clubId, load]);
  return { members, setMembers, invitations, setInvitations, loading, error, reload: load };
}

interface ClubFiguresProps {
  counts: ClubCounts | undefined;
}

function ClubFigures({ counts }: ClubFiguresProps) {
  if (!counts) return null;
  const items: [string, number][] = [
    ['Membres', counts.members],
    ['Plongeurs', counts.divers],
    ['Sites', counts.sites],
    ['Plongées archivées', counts.dives_archived],
  ];
  return (
    <div className="kpi-grid" role="list" aria-label="Le club en chiffres">
      {items.map(([k, v]) => (
        <div key={k} className="kpi" role="listitem">
          <span className="v">{v ?? 0}</span>
          <span className="k">{k}</span>
        </div>
      ))}
    </div>
  );
}

interface ClubHeadProps {
  name: string;
  role: Role | null;
  onStats: () => void;
}

function ClubHead({ name, role, onStats }: ClubHeadProps) {
  return (
    <div className="page-head">
      <p className="step-tag">
        <Icon.Flag />
        Club courant
      </p>
      <h1>{name}</h1>
      <p className="club-role">
        Votre rôle :{' '}
        <Pill tone="ink" className="lg">
          {roleLabel(role)}
        </Pill>
      </p>
      {role && <p className="small">{ROLE_HINTS[role]}</p>}
      <div className="page-head-actions">
        <button type="button" className="btn" onClick={onStats}>
          <Icon.Chart />
          Statistiques du club
        </button>
      </div>
    </div>
  );
}

interface ScreenClubProps {
  onNavigate: (screen: string) => void;
}

export function ScreenClub({ onNavigate }: ScreenClubProps) {
  const { user, refreshUser } = useAuth();
  const club = useClub();
  const online = useOnline();
  const { showToast } = useToasts();
  const clubId = club.club?.id || user?.club_id;
  const canManage = club.can('club.manage');
  const m = useMembers(online, clubId);
  const clubs = useMemberships(online, clubId);
  const name = club.club?.nom || user?.club_nom || 'Club sans nom';
  const me = m.members.find((x) => x.is_me);
  const directory = useClubDirectory(online, clubId);
  const joins = useJoinRequests(canManage && online, clubId);
  // Club personnel jamais nommé : l'utilisateur n'a pas encore rejoint ni créé son club.
  const unattached = !!club.club && isUnnamedClub(club.club) && (club.info?.counts?.members ?? 1) <= 1;

  const onSaved = async (payload: ClubInfo) => {
    club.setInfo(payload);
    await refreshUser();
  };

  const onSwitch = async (target: Membership) => {
    await club.switchClub(target.club_id);
    showToast({
      tone: 'ok',
      title: 'Club changé',
      body: `Vous travaillez maintenant pour ${target.nom || 'ce club'}.`,
    });
    onNavigate('home');
  };

  const onCreate = async (fields: ClubFields) => {
    const res = await club.createClub(fields);
    showToast({
      tone: 'ok',
      title: 'Club créé',
      body: `Vous êtes responsable de ${res?.club?.nom || 'ce club'}. Complétez sa fiche puis invitez ses membres.`,
    });
    window.scrollTo(0, 0);
  };

  const onJoinAccepted = () => {
    club.refresh();
    m.reload();
  };

  const directoryCards = (
    <>
      <ClubJoinCard directory={directory} online={online} />
      <ClubCreateCard directory={directory} online={online} onCreate={onCreate} />
    </>
  );

  const onLeft = async () => {
    try {
      const res = await club.reloadCurrentClub();
      showToast({
        tone: 'ok',
        title: 'Club quitté',
        body: `Club courant : ${res?.club?.nom || 'votre club personnel'}.`,
      });
    } catch (err) {
      showToast({ tone: 'warn', title: 'Club à recharger', body: errorMessage(err) });
    }
    onNavigate('home');
  };

  return (
    <div>
      <ClubHead name={name} role={club.role} onStats={() => onNavigate('stats')} />
      {!online && (
        <Notice tone="info" title="Hors ligne">
          Dernières informations connues. Modifications, membres et invitations demandent le réseau.
        </Notice>
      )}
      {!!club.error && online && !club.info && (
        <Alert tone="warn" title="Club indisponible">
          {describeApiError(club.error, 'consulter le club')}
        </Alert>
      )}
      {unattached && (
        <Notice tone="signal" title="Rattachez-vous à votre club">
          Votre compte n'appartient encore à aucun club. Demandez à rejoindre le vôtre dans l'annuaire ci-dessous, ou
          créez-le s'il n'y figure pas encore.
        </Notice>
      )}
      {unattached && directoryCards}
      <ClubFigures counts={club.info?.counts} />
      {canManage && (
        <ClubJoinRequestsCard
          requests={joins.requests}
          setRequests={joins.setRequests}
          online={online}
          onAccepted={onJoinAccepted}
        />
      )}
      {clubs && clubs.length > 1 && (
        <ClubSwitcherCard clubs={clubs} online={online} currentName={name} onSwitch={onSwitch} />
      )}
      {club.club && (
        <ClubInfoCard key={club.club.id} club={club.club} canManage={canManage} online={online} onSaved={onSaved} />
      )}
      <ClubDriveCard drive={club.info?.drive} canManage={canManage} online={online} onChanged={club.refresh} />
      {!!m.error && <Alert tone="warn">{describeApiError(m.error, 'voir les membres')}</Alert>}
      <ClubMembersCard
        members={m.members}
        loading={m.loading}
        canManage={canManage}
        online={online}
        setMembers={m.setMembers}
        onChanged={club.refresh}
      />
      {canManage && (
        <ClubInvitationsCard invitations={m.invitations} setInvitations={m.setInvitations} online={online} />
      )}
      {!canManage && (
        <p className="disclaimer">
          <StatusIcon tone="info" /> Pour inviter quelqu'un ou changer un rôle, adressez-vous au responsable du club.
        </p>
      )}
      {!unattached && directoryCards}
      <ClubDangerZone
        clubName={name}
        myUserId={me?.user_id ?? null}
        canManage={canManage}
        online={online}
        onLeft={onLeft}
      />
    </div>
  );
}
