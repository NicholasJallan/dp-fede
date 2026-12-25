// DP Assistant — Contexte « club courant » : informations, rôle, droits,
// changement de club et invitation en attente.
//
//   const club = useClub();
//   club.can('divers.write')   // matrice docs/api-club.md (droits serveur prioritaires)
//   await club.switchClub(id)  // purge les données locales de l'ancien club puis resynchronise
//   await club.createClub(f)   // POST /api/clubs : nouveau club courant (responsable)
//
// Club quitté ou retiré (403 CLUB_NOT_MEMBER sur n'importe quelle requête,
// événement dp:clubNotMember) : actions « à revoir » de ce club retirées de
// l'outbox, club courant oublié puis relu au serveur (données locales de
// l'ancien club purgées), et avis `lostClub` proposant de supprimer les
// données de l'appareil.
//
// Le dernier GET /api/club est gardé en localStorage : rôle et droits restent
// connus hors ligne. Sans réponse ni instantané, le rôle de /api/auth/me
// (club_role) s'applique.

import { errorMessage } from '../api/errors.ts';
import type { ClubFields, ClubInfo, Role, User } from '../api/types.ts';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { AuthMode } from '../auth/auth-context.tsx';
import type { Jurisdiction } from '../domain/types.ts';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/api.ts';
import { DEFAULT_JURISDICTION, normalizeJurisdiction } from '../domain/index.ts';
import { STORAGE_KEYS } from '../api/storage-keys.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { offlineStore } from '../offline/offline-store.ts';
import { bindLocalDataToClub } from '../offline/club-scope.ts';
import { sync } from '../offline/sync.ts';
import { can as canRole } from './permissions.ts';
import { handleClubNotMember } from './membership-lost.ts';
import { getCurrentClubId } from '../api/club-header.ts';
import { captureInvitationFromUrl, clearPendingInvitation, readPendingInvitation } from './invitation.ts';

type ClubPayload = ClubInfo | null;

/** Club dont l'utilisateur vient de perdre l'accès. */
export interface LostClub {
  clubId: string | null;
  name: string | null;
  removed: number;
}

export interface ClubContextValue {
  info: ClubInfo | null;
  club: ClubInfo['club'] | null;
  jurisdiction?: Jurisdiction;
  role: Role | null;
  permissions: Record<string, boolean> | null;
  error: unknown;
  clubsCount: number;
  can: (permission: string) => boolean;
  refresh: () => Promise<ClubPayload>;
  switchClub: (clubId: string) => Promise<ClubPayload>;
  createClub: (fields: ClubFields) => Promise<ClubPayload>;
  acceptInvitation: (token: string) => Promise<ClubPayload>;
  reloadCurrentClub: () => Promise<ClubPayload>;
  setInfo: Dispatch<SetStateAction<ClubPayload>>;
  invitationToken: string | null;
  dismissInvitation: () => void;
  lostClub: LostClub | null;
  dismissLostClub: () => void;
}

const ClubContext = createContext<ClubContextValue | null>(null);

function readSnapshot(): ClubPayload {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLUB_SNAPSHOT);
    const data = raw ? JSON.parse(raw) : null;
    return data?.club?.id ? data : null;
  } catch {
    return null;
  }
}

function writeSnapshot(data: ClubInfo) {
  try {
    localStorage.setItem(STORAGE_KEYS.CLUB_SNAPSHOT, JSON.stringify(data));
  } catch {
    /* quota : mémoire seule */
  }
}

// Invitation en attente : lue au démarrage puis à chaque changement de fragment.
function usePendingInvitation(): [string | null, () => void] {
  const [token, setToken] = useState(() => readPendingInvitation());
  useEffect(() => {
    const onHash = () => setToken(captureInvitationFromUrl());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const dismiss = useCallback(() => {
    clearPendingInvitation();
    setToken(null);
  }, []);
  return [token, dismiss];
}

function useClubInfo(user: User | null | undefined, authMode: AuthMode) {
  const [info, setInfo] = useState(() => readSnapshot());
  const [error, setError] = useState<unknown>(null);
  const refresh = useCallback(async () => {
    try {
      const data = await api.club.get();
      setInfo(data);
      writeSnapshot(data);
      setError(null);
      return data;
    } catch (err) {
      setError(err);
      return null;
    }
  }, []);
  useEffect(() => {
    if (user && authMode === 'online') refresh();
  }, [user?.id, user?.club_id, authMode, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  return { info, setInfo, error, refresh };
}

// 403 CLUB_NOT_MEMBER (dp:clubNotMember) : purge des actions en revue du club
// refusé et, s'il s'agissait du club courant, resynchronisation sur le club
// que choisit le serveur. Un seul traitement à la fois.
function useLostClub({
  info,
  authMode,
  applyClubChange,
}: {
  info: ClubPayload;
  authMode: AuthMode;
  applyClubChange: (payload: ClubPayload) => Promise<ClubPayload>;
}) {
  const [lostClub, setLostClub] = useState<LostClub | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    const onLost = async (e: WindowEventMap['dp:clubNotMember']) => {
      if (busy.current) return;
      busy.current = true;
      const clubId = e.detail?.clubId || null;
      const name = clubId && info?.club?.id === clubId ? info?.club.nom || null : null;
      try {
        const { removed, wasCurrent } = await handleClubNotMember({ clubId });
        if (wasCurrent && authMode === 'online') await applyClubChange(await api.club.get());
        if (wasCurrent || removed > 0) setLostClub({ clubId, name, removed });
      } catch (err) {
        console.warn('[club] resynchronisation après club quitté :', errorMessage(err));
      } finally {
        busy.current = false;
      }
    };
    window.addEventListener('dp:clubNotMember', onLost);
    return () => window.removeEventListener('dp:clubNotMember', onLost);
  }, [info, authMode, applyClubChange]);
  const dismiss = useCallback(() => setLostClub(null), []);
  return { lostClub, dismiss };
}

interface ClubProviderProps {
  children: ReactNode;
}

export function ClubProvider({ children }: ClubProviderProps) {
  const { user, authMode, refreshUser } = useAuth();
  const { info, setInfo, error, refresh } = useClubInfo(user, authMode);
  const [invitationToken, dismissInvitation] = usePendingInvitation();

  // Nouveau club courant (payload au format GET /api/club) : purge des
  // données de l'ancien club, compte relu, resynchronisation.
  const applyClubChange = useCallback(
    async (payload: ClubPayload) => {
      if (payload?.club?.id) await bindLocalDataToClub(offlineStore, payload.club.id);
      if (payload) {
        setInfo(payload);
        writeSnapshot(payload);
      }
      await refreshUser();
      sync.trigger('club-changed');
      return payload;
    },
    [refreshUser, setInfo],
  );

  const switchClub = useCallback(
    async (clubId: string) => applyClubChange(await api.club.switch(clubId)),
    [applyClubChange],
  );

  const createClub = useCallback(
    async (fields: ClubFields) => applyClubChange(await api.clubs.create(fields)),
    [applyClubChange],
  );

  const acceptInvitation = useCallback(
    async (token: string) => {
      const res = await api.club.invitations.accept(token);
      dismissInvitation();
      return applyClubChange(res);
    },
    [applyClubChange, dismissInvitation],
  );

  // Après « quitter le club » ou sa suppression : le serveur choisit le club
  // suivant. Le club quitté est d'abord oublié (sinon X-DP-Club le viserait
  // encore → 403) et ses actions « à revoir » retirées de l'outbox.
  const reloadCurrentClub = useCallback(async () => {
    await handleClubNotMember({ clubId: getCurrentClubId() });
    return applyClubChange(await api.club.get());
  }, [applyClubChange]);

  const lost = useLostClub({ info, authMode, applyClubChange });

  // Club changé ailleurs (détecté par la sync) : relire club et compte.
  useEffect(() => {
    const onChanged = (e: WindowEventMap['dp:clubChanged']) => {
      if (e.detail?.to && e.detail.to === info?.club?.id) return;
      refresh();
      refreshUser();
    };
    window.addEventListener('dp:clubChanged', onChanged);
    return () => window.removeEventListener('dp:clubChanged', onChanged);
  }, [info?.club?.id, refresh, refreshUser]);

  const value = useMemo((): ClubContextValue => {
    // Instantané d'un autre club (changement pas encore relu) : ignoré.
    const current = info && (!user?.club_id || info.club?.id === user.club_id) ? info : null;
    const role = current?.role || user?.club_role || null;
    const permissions = current?.permissions || null;
    return {
      info: current,
      club: current?.club || null,
      // Juridiction d'origine du club : repli quand le pays du site est inconnu.
      jurisdiction:
        normalizeJurisdiction(current?.club?.jurisdiction ?? user?.club_jurisdiction) ?? DEFAULT_JURISDICTION,
      role,
      permissions,
      error,
      clubsCount: current?.clubs_count ?? user?.club_count ?? 1,
      can: (permission: string) => canRole(role, permission, permissions),
      refresh,
      switchClub,
      createClub,
      acceptInvitation,
      reloadCurrentClub,
      setInfo,
      invitationToken,
      dismissInvitation,
      lostClub: lost.lostClub,
      dismissLostClub: lost.dismiss,
    };
  }, [
    info,
    user?.club_id,
    user?.club_role,
    user?.club_count,
    user?.club_jurisdiction,
    error,
    refresh,
    switchClub,
    createClub,
    acceptInvitation,
    reloadCurrentClub,
    setInfo,
    invitationToken,
    dismissInvitation,
    lost.lostClub,
    lost.dismiss,
  ]);

  return <ClubContext.Provider value={value}>{children}</ClubContext.Provider>;
}

// Hors fournisseur (tests de composants isolés) : aucun droit masqué.
const NO_CLUB: ClubContextValue = {
  info: null,
  club: null,
  role: null,
  permissions: null,
  error: null,
  clubsCount: 1,
  can: () => true,
  refresh: async () => null,
  switchClub: async () => null,
  createClub: async () => null,
  acceptInvitation: async () => null,
  reloadCurrentClub: async () => null,
  setInfo: () => {},
  invitationToken: null,
  dismissInvitation: () => {},
  lostClub: null,
  dismissLostClub: () => {},
};

export function useClub(): ClubContextValue {
  return useContext(ClubContext) || NO_CLUB;
}
