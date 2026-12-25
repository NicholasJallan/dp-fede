// DP Assistant — Shell principal : composition des hooks d'état et des
// composants de mise en page (topbar, stepper, écran courant, modales).

import type { User } from '../api/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import type { DiveMode } from './derive.ts';
import type { DiveSession } from './hooks/use-dive-session.ts';
import type { SetScreen } from './hooks/use-step-navigation.ts';
import React, { useState, useEffect, useMemo } from 'react';
import { ToastProvider, useToasts } from '../components/toast.tsx';
import { AuthProvider, useAuth } from '../auth/auth-context.tsx';
import { ClubProvider, useClub } from '../club/club-context.tsx';
import { InvitationDialog } from '../screens/club/invitation-dialog.tsx';
import { ErrorBoundary } from '../components/error-boundary.tsx';
import { SyncDrawer } from '../components/components.tsx';
import { useAutoSave } from '../offline/use-auto-save.tsx';
import { useOnline } from '../offline/use-online.tsx';
import { sync } from '../offline/sync.ts';
import { outbox } from '../offline/outbox.ts';
import { STORAGE_KEYS } from '../api/storage-keys.ts';
import { ScreenLogin } from '../screens/screen-login.tsx';
import { SplashScreen } from '../screens/screen-splash.tsx';
import { useAuthExpired } from './hooks/use-auth-expired.ts';
import { useOutboxItems } from './hooks/use-outbox-items.ts';
import { useDirectory } from './hooks/use-directory.ts';
import { useDiveDivers } from './hooks/use-dive-divers.ts';
import { useDiveRules } from './hooks/use-dive-rules.ts';
import { useDiveSession } from './hooks/use-dive-session.ts';
import { useDiveLifecycle, useReplacedDive } from './hooks/use-dive-lifecycle.ts';
import { useDiveActions } from './hooks/use-dive-actions.ts';
import { useStepNavigation, stepFlags } from './hooks/use-step-navigation.ts';
import { useTheme } from './hooks/use-theme.ts';
import { useMediaQuery } from './hooks/use-media-query.ts';
import { useStoragePersist } from './hooks/use-storage-persist.ts';
import {
  computeProfilNotes,
  computeBlockingPalSummary,
  checklistProgress,
  areAllPalanqueesFinished,
  exitProgress,
  GO_DECISION_ID,
} from './derive.ts';
import { AuthExpiredBanner, ReviewBanner, ClubLostBanner } from './components/AuthExpiredBanner.tsx';
import { SaveFailureBanner, DiveConflictBanner } from './components/DiveSafetyBanners.tsx';
import { conflictedDiveIds } from '../offline/dive-conflicts.ts';
import { startedDiveIds } from '../offline/dive-safety.ts';
import { getCurrentClubId } from '../api/club-header.ts';
import { Topbar } from './components/Topbar.tsx';
import { DiveStepper } from './components/DiveStepper.tsx';
import { AdminNav } from './components/AdminNav.tsx';
import { SideSummary, SideSummaryCompact } from './components/SideSummary.tsx';
import { FootNav } from './components/FootNav.tsx';
import { UrgenceModal } from './components/UrgenceModal.tsx';
import { ConfirmLogoutModal, ConfirmStartModal, StepConfirmModal } from './components/ConfirmModals.tsx';
import { ScreenRouter } from './components/ScreenRouter.tsx';

// Club courant changé (switch, invitation, retrait, autre appareil) : la
// plongée ouverte appartient à l'ancien club — on la ferme et on revient à
// l'accueil, qui affiche les plongées du nouveau club.
function useCloseDiveOnClubChange(
  session: DiveSession,
  setScreen: SetScreen,
  setDiveMode: Dispatch<SetStateAction<DiveMode>>,
) {
  const { resetDiveState, setCurrentDiveId } = session;
  useEffect(() => {
    const onChanged = () => {
      resetDiveState();
      setCurrentDiveId(null);
      setDiveMode('prepare');
      setScreen((s) => (s === 'club' || s === 'stats' ? s : 'home'));
    };
    window.addEventListener('dp:clubChanged', onChanged);
    return () => window.removeEventListener('dp:clubChanged', onChanged);
  }, [resetDiveState, setCurrentDiveId, setScreen, setDiveMode]);
}

// Migration one-time : supprimer l'ancien brouillon localStorage v1 (désormais obsolète)
function useLegacyDraftCleanup() {
  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_KEYS?.LEGACY_V1 || 'dp-assistant-v1');
    } catch {
      /* stockage indisponible : rien à nettoyer */
    }
  }, []);
}

// Écran d'accueil animé affiché à chaque connexion d'un utilisateur.
function useSplash(user: User | null | undefined): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [showSplash, setShowSplash] = useState(false);
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    setShowSplash(true);
  }, [userId]);
  return [showSplash, setShowSplash];
}

// Tout l'état du shell : session de plongée, annuaire, navigation, modales.
function useAppController() {
  const { user, loading: authLoading, logout } = useAuth();
  const { showToast } = useToasts();
  const online = useOnline();
  const authExpired = useAuthExpired(user?.id);
  const outboxItems = useOutboxItems(user);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // 'prepare' : étapes 1-3 (profil→palanquées→check-list phase 1)
  // 'execute' : étapes 3-5 (check-list phase 2→fiche→archive)
  const [screen, setScreen] = useState('home');
  const [diveMode, setDiveMode] = useState<DiveMode>('prepare');
  // Modal « Urgence » accessible en un geste pendant le suivi temps réel.
  const [urgenceOpen, setUrgenceOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const session = useDiveSession();
  useLegacyDraftCleanup();
  const [showSplash, setShowSplash] = useSplash(user);
  const directory = useDirectory(user);
  const diveRules = useDiveRules(session.answers);
  const diveDivers = useDiveDivers(directory.divers, user, diveRules.jurisdiction);
  const { theme, toggle: toggleTheme } = useTheme();
  useStoragePersist(user);

  // Auto-save debounced (500 ms) vers le serveur ; flushSave(id) force un
  // envoi immédiat avant unmount / navigation entre plongées.
  const flushSave = useAutoSave({
    diveId: session.currentDiveId,
    user,
    plongeeFigee: session.plongeeFigee,
    answers: session.answers,
    palanquees: session.palanquees,
    checked: session.checked,
    comments: session.comments,
    pressions: session.pressions,
    realises: session.realises,
    heuresDebut: session.heuresDebut,
    departs: session.departs,
    heuresFin: session.heuresFin,
    abandons: session.abandons,
  });
  useDiveLifecycle(session, flushSave);
  useReplacedDive(session);
  useCloseDiveOnClubChange(session, setScreen, setDiveMode);

  const actions = useDiveActions({
    session,
    flushSave,
    showToast,
    setScreen,
    setDiveMode,
    refreshDiversAndSites: directory.refreshDiversAndSites,
  });

  const derived = useMemo(() => computeProfilNotes(session.answers), [session.answers]);
  const blockingPalSummary = useMemo(
    () => computeBlockingPalSummary(session.palanquees, diveDivers, diveRules.ruleAnswers, diveRules.rules),
    [session.palanquees, diveDivers, diveRules],
  );
  const flags = stepFlags(screen, session.heuresDebut);
  const allPalanqueesFinished = areAllPalanqueesFinished(
    session.palanquees,
    session.heuresDebut,
    session.heuresFin,
    session.abandons,
  );
  const nav = useStepNavigation({
    screen,
    setScreen,
    diveMode,
    session,
    flags,
    blockingPalSummary,
    allPalanqueesFinished,
    startPreparation: actions.startPreparation,
    finishPreparation: actions.finishPreparation,
  });

  return {
    user,
    authLoading,
    logout,
    online,
    authExpired,
    outboxItems,
    drawerOpen,
    setDrawerOpen,
    screen,
    setScreen,
    diveMode,
    urgenceOpen,
    setUrgenceOpen,
    confirmLogout,
    setConfirmLogout,
    showSplash,
    setShowSplash,
    session,
    directory,
    diveDivers,
    flushSave,
    actions,
    derived,
    blockingPalSummary,
    flags,
    allPalanqueesFinished,
    nav,
    theme,
    toggleTheme,
    progress: checklistProgress(diveRules.ruleAnswers, session.checked, diveMode, diveRules.rules),
    exit: exitProgress(session.palanquees, session.heuresDebut, session.heuresFin, session.abandons),
  };
}

/** Cadre affiché une fois la session connue : `user` y est toujours. */
type AppController = ReturnType<typeof useAppController> & { user: User };

interface AppHeaderProps {
  ctl: AppController;
}

function AppHeader({ ctl }: AppHeaderProps) {
  const { user, session, flags, screen, setScreen, outboxItems } = ctl;
  const goHome = () => {
    if (session.currentDiveId) ctl.flushSave(session.currentDiveId);
    setScreen('home');
  };
  // Un conflit entre appareils a son propre bandeau (choix du DP), dans son club.
  const clubId = getCurrentClubId();
  const conflicts = conflictedDiveIds(outboxItems.filter((it) => it.club_id === clubId));
  const reviewCount = outboxItems.filter(
    (it) => it.status === 'review' && !conflicts.includes(it.payload.client_uuid || ''),
  ).length;
  const club = useClub();
  return (
    <>
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <Topbar
        user={user}
        online={ctl.online}
        outboxItems={outboxItems}
        screen={screen}
        showHomeLink={flags.isStepScreen || flags.isAdminScreen}
        theme={ctl.theme}
        onToggleTheme={ctl.toggleTheme}
        onHome={goHome}
        onOpenDrawer={() => ctl.setDrawerOpen(true)}
        onNavigate={setScreen}
        onLogout={() => (outboxItems.length > 0 ? ctl.setConfirmLogout(true) : ctl.logout())}
      />
      {/* keepLocal : l'outbox est rejouée après reconnexion ; le bandeau propose aussi de tout effacer. */}
      {ctl.authExpired && <AuthExpiredBanner onReconnect={() => ctl.logout({ keepLocal: true })} />}
      {club.lostClub && <ClubLostBanner lost={club.lostClub} onDismiss={club.dismissLostClub} />}
      <SaveFailureBanner />
      {conflicts.map((id) => (
        <DiveConflictBanner key={id} diveId={id} online={ctl.online} />
      ))}
      {reviewCount > 0 && <ReviewBanner count={reviewCount} onOpen={() => ctl.setDrawerOpen(true)} />}
      {flags.isStepScreen && (
        <DiveStepper
          currentStepIdx={flags.currentStepIdx}
          diveMode={ctl.diveMode}
          plongeeFigee={session.plongeeFigee}
          divePlongeesEnCours={flags.divePlongeesEnCours}
        />
      )}
      {flags.isAdminScreen && <AdminNav screen={screen} user={user} onNavigate={setScreen} />}
    </>
  );
}

interface AppOverlaysProps {
  ctl: AppController;
}

function AppOverlays({ ctl }: AppOverlaysProps) {
  const { session, actions, outboxItems, online } = ctl;
  const club = useClub();
  return (
    <>
      {club.invitationToken && !ctl.showSplash && <InvitationDialog onAccepted={() => ctl.setScreen('home')} />}
      {ctl.confirmLogout && (
        <ConfirmLogoutModal
          count={outboxItems.length}
          startedDives={startedDiveIds(outboxItems).size}
          onCancel={() => ctl.setConfirmLogout(false)}
          onConfirm={() => {
            ctl.setConfirmLogout(false);
            ctl.logout();
          }}
        />
      )}
      {ctl.urgenceOpen && (
        <UrgenceModal answers={session.answers} user={ctl.user} onClose={() => ctl.setUrgenceOpen(false)} />
      )}
      {ctl.drawerOpen && (
        <SyncDrawer
          items={outboxItems}
          online={online}
          onClose={() => ctl.setDrawerOpen(false)}
          onForceSync={() => sync.trigger('user-force')}
          onRetryReview={() => outbox.retryNow().then(() => sync.trigger('user-retry'))}
        />
      )}
      {ctl.showSplash && <SplashScreen user={ctl.user} onClose={() => ctl.setShowSplash(false)} />}
      {/* Modale ±4 h avant démarrage */}
      {actions.confirmStart && (
        <ConfirmStartModal
          confirmStart={actions.confirmStart}
          onCancel={() => actions.setConfirmStart(null)}
          onConfirm={actions.confirmStartExecution}
        />
      )}
      {/* Modale de confirmation / blocage avant archivage */}
      {session.confirmModal && (
        <StepConfirmModal
          kind={session.confirmModal}
          blockingPalSummary={ctl.blockingPalSummary}
          onOverride={ctl.nav.overridePalBlocking}
          onClose={() => session.setConfirmModal(false)}
          onConfirm={ctl.nav.confirmArchive}
        />
      )}
    </>
  );
}

interface AppShellProps {
  ctl: AppController;
}

function AppShell({ ctl }: AppShellProps) {
  const { screen, session, flags } = ctl;
  // Palanquées : la largeur d'une tablette couchée sert aux cartes (deux
  // colonnes) ; la synthèse y reste repliée au-dessus.
  const wide = useMediaQuery(screen === 'palanquees' ? '(min-width: 1360px)' : '(min-width: 980px)');
  const useSide = flags.isStepScreen && screen !== 'fiche' && screen !== 'archive';
  const summaryProps = { answers: session.answers, palanquees: session.palanquees, sites: ctl.directory.sites };
  return (
    <div className={`app ${flags.isStepScreen ? 'has-footnav' : ''}`} data-mode={ctl.diveMode}>
      <AppHeader ctl={ctl} />
      <main id="main" tabIndex={-1} className={`main ${useSide && wide ? 'with-side' : ''}`}>
        <div>
          {useSide && !wide && <SideSummaryCompact {...summaryProps} />}
          <ErrorBoundary resetKey={screen}>
            <ScreenRouter
              screen={screen}
              session={session}
              directory={ctl.directory}
              diveDivers={ctl.diveDivers}
              derived={ctl.derived}
              diveMode={ctl.diveMode}
              actions={ctl.actions}
              user={ctl.user}
              onNavigate={ctl.setScreen}
            />
          </ErrorBoundary>
        </div>
        {useSide && wide && <SideSummary {...summaryProps} />}
      </main>
      {flags.isStepScreen && (
        <FootNav
          screen={screen}
          currentStepIdx={flags.currentStepIdx}
          diveMode={ctl.diveMode}
          plongeeFigee={session.plongeeFigee}
          divePlongeesEnCours={flags.divePlongeesEnCours}
          archiveDone={session.archiveDone}
          allPalanqueesFinished={ctl.allPalanqueesFinished}
          goDecision={!!session.checked[GO_DECISION_ID]}
          progress={ctl.progress}
          exit={ctl.exit}
          onUrgence={() => ctl.setUrgenceOpen(true)}
          onPrev={ctl.nav.goPrev}
          onNext={ctl.nav.goNext}
          onFinish={ctl.actions.finishDive}
        />
      )}
      <AppOverlays ctl={ctl} />
    </div>
  );
}

function AppInner() {
  const ctl = useAppController();
  if (ctl.authLoading) {
    return (
      <div className="app-loading" role="status">
        Chargement de la session…
      </div>
    );
  }
  if (!ctl.user) return <ScreenLogin />;
  return <AppShell ctl={{ ...ctl, user: ctl.user }} />;
}

// Une autre identité (déconnexion, compte supprimé puis autre compte) remonte
// toute l'application : aucun état de l'ancien compte (annuaire, plongée
// ouverte) ne survit dans l'onglet.
function AppForUser() {
  const { user } = useAuth();
  return <AppInner key={user?.id ?? 'anonyme'} />;
}

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <ClubProvider>
            <AppForUser />
          </ClubProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
