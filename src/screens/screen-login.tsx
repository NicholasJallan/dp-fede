// DP Assistant — Connexion Google.

import { errorMessage } from '../api/errors.ts';
import React, { useEffect, useRef, useState } from 'react';
import type { LoginNotice } from '../auth/auth-context.tsx';
import { useAuth } from '../auth/auth-context.tsx';
import { useOnline } from '../offline/use-online.tsx';
import { Notice } from '../components/ui.tsx';
import { BrandMark } from '../components/icons.tsx';
import { readPendingInvitation } from '../club/invitation.ts';
import { RetainedFacts } from './club/retained-facts.tsx';
import { DeviceDataPurgeButton } from '../components/device-data-purge.tsx';
import { hasLocalData } from '../auth/local-data.ts';
import { countVaultedDives } from '../offline/dive-vault.ts';
import { offlineStore } from '../offline/offline-store.ts';

interface SessionNoticeProps {
  notice: LoginNotice;
}

// Message de fin de session (ex. compte supprimé) : texte du serveur et
// fiches de sécurité conservées (art. A322-72), s'il y en a.
function SessionNotice({ notice }: SessionNoticeProps) {
  return (
    <Notice tone={notice.tone || 'ok'} title={notice.title} live>
      <p>{notice.message}</p>
      {notice.retained && <RetainedFacts retained={notice.retained} />}
    </Notice>
  );
}

// Données restées sur l'appareil (déconnexion « garder mes saisies », session
// expirée) : proposer de les effacer avant de laisser l'appareil.
function useLeftoverData() {
  const [left, setLeft] = useState(false);
  useEffect(() => {
    let cancelled = false;
    hasLocalData().then((v) => {
      if (!cancelled) setLeft(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return left;
}

// Fiches commencées, scellées à la déconnexion de leur auteur.
function useVaultedDives() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    countVaultedDives(offlineStore)
      .then((n) => !cancelled && setCount(n))
      .catch((err: unknown) => console.warn('[auth] coffre illisible :', errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, []);
  return count;
}

function ScreenLogin() {
  const { handleGoogleCredential, loginNotice } = useAuth();
  const invitation = readPendingInvitation();
  const btnRef = useRef<HTMLDivElement>(null);
  const online = useOnline();
  const leftover = useLeftoverData();
  const vaulted = useVaultedDives();
  const [configError, setConfigError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function init() {
      if (cancelled) return;
      // GIS charge en asynchrone : on réessaie toutes les 150 ms.
      if (!window.google?.accounts?.id) {
        timer = setTimeout(init, 150);
        return;
      }
      const clientId = window.GOOGLE_CLIENT_ID;
      if (!clientId || clientId === 'GOOGLE_CLIENT_ID_PLACEHOLDER') {
        console.error('[auth] GOOGLE_CLIENT_ID absent : bouton de connexion non affiché');
        setConfigError(true);
        return;
      }
      google.accounts.id.initialize({ client_id: clientId, callback: handleGoogleCredential, auto_select: false });
      if (btnRef.current) {
        google.accounts.id.renderButton(btnRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          locale: 'fr',
          width: 280,
        });
      }
    }

    init();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [handleGoogleCredential]);

  return (
    <main className="login-shell">
      <div className="login-card">
        <img src="logo-ffessm.png" alt="FFESSM" className="login-logo" width="56" height="56" />
        <div className="login-brand">
          <BrandMark />
          <span>DP Assistant</span>
        </div>
        {loginNotice && <SessionNotice notice={loginNotice} />}
        <h1>Connexion</h1>
        <p className="login-sub">
          Aide au directeur de plongée : palanquées, check-list et fiche de sécurité selon le Code du sport.
        </p>
        {invitation && (
          <Notice tone="info" title="Invitation à rejoindre un club">
            Connectez-vous avec le compte Google de l'adresse invitée : l'invitation s'affichera ensuite.
          </Notice>
        )}
        <div className="login-btn-wrap" ref={btnRef}></div>
        {configError && (
          <Notice tone="err" title="Connexion indisponible">
            Le service de connexion Google n'est pas configuré sur ce serveur. Prévenez l'administrateur.
          </Notice>
        )}
        {!online && (
          <Notice tone="warn" title="Hors ligne">
            La première connexion demande internet. Si vous vous êtes connecté récemment sur cet appareil, rechargez la
            page une fois en ligne.
          </Notice>
        )}
        {vaulted > 0 && (
          <Notice
            tone="warn"
            title={
              vaulted > 1 ? `${vaulted} fiches de sécurité à envoyer` : 'Une fiche de sécurité commencée est à envoyer'
            }
          >
            Reconnectez-vous sur cet appareil avec le compte qui l'a saisie : elle sera rouverte et envoyée au club.
          </Notice>
        )}
        {leftover && (
          <Notice tone="info" title="Données présentes sur cet appareil" actions={<DeviceDataPurgeButton />}>
            Des saisies d'une session précédente sont conservées ici (elles repartiront après connexion avec le même
            compte). Sur un appareil partagé, supprimez-les.
          </Notice>
        )}
        <p className="login-legal">Données hébergées en Europe, jamais transmises à des tiers.</p>
      </div>
    </main>
  );
}

export { ScreenLogin };
