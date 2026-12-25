// Aiguillage de l'écran courant (étapes de plongée et écrans d'administration).

import type { User } from '../../api/types.ts';
import type { Diver } from '../../domain/types.ts';
import type { DiveMode, ProfilNote } from '../derive.ts';
import type { Directory } from '../hooks/use-directory.ts';
import type { DiveActions } from '../hooks/use-dive-actions.ts';
import type { DiveSession } from '../hooks/use-dive-session.ts';
import React, { Suspense } from 'react';
import { ScreenHome } from '../../screens/screen-home.tsx';
import { ScreenProfil } from '../../screens/screen-profil.tsx';
import { ScreenPalanquees } from '../../screens/screen-palanquees.tsx';
import { ScreenChecklist } from '../../screens/screen-checklist.tsx';
import { ScreenFiche } from '../../screens/screen-fiche.tsx';
import { ScreenArchive } from '../../screens/screen-archive.tsx';
import {
  ScreenAccount,
  ScreenAdminDivers,
  ScreenAdminSites,
  ScreenAdminUsers,
  ScreenArchives,
  ScreenClub,
  ScreenImport,
  ScreenStats,
} from '../lazy-screens.ts';
import { isSuperAdmin } from '../../auth/super-admin.ts';
import { ADMIN_SCREENS } from '../constants.ts';
import { api } from '../../api/api.ts';

interface DiveStepScreenProps {
  screen: string;
  session: DiveSession;
  directory: Directory;
  diveDivers: Diver[];
  derived: { notes: ProfilNote[] };
  diveMode: DiveMode;
  actions: DiveActions;
  onNavigate: (screen: string) => void;
}

// divers : annuaire vu dans le cadre de la structure (useDiveDivers).
function DiveStepScreen({
  screen,
  session,
  directory,
  diveDivers: divers,
  derived,
  diveMode,
  actions,
  onNavigate,
}: DiveStepScreenProps) {
  const s = session;
  const { setDivers, sites, setSites } = directory;
  switch (screen) {
    case 'profil':
      return (
        <ScreenProfil
          answers={s.answers}
          setAnswer={s.setAnswer}
          derived={derived}
          divers={divers}
          setDivers={setDivers}
          sites={sites}
          setSites={setSites}
        />
      );
    case 'palanquees':
      return (
        <ScreenPalanquees
          divers={divers}
          setDivers={setDivers}
          palanquees={s.palanquees}
          setPalanquees={s.setPalanquees}
          answers={s.answers}
          setAnswer={s.setAnswer}
          diveId={s.currentDiveId}
        />
      );
    case 'checklist':
      return (
        <ScreenChecklist
          answers={s.answers}
          setAnswer={s.setAnswer}
          checked={s.checked}
          setChecked={s.updateChecked}
          comments={s.comments}
          setComment={s.updateComment}
          mode={diveMode}
        />
      );
    case 'fiche':
      return (
        <ScreenFiche
          answers={s.answers}
          palanquees={s.palanquees}
          divers={divers}
          setAnswer={s.setAnswer}
          pressions={s.pressions}
          setPressions={s.setPressions}
          realises={s.realises}
          setRealises={s.setRealises}
          heuresDebut={s.heuresDebut}
          setHeuresDebut={s.setHeuresDebut}
          departs={s.departs}
          setDeparts={s.setDeparts}
          heuresFin={s.heuresFin}
          setHeuresFin={s.setHeuresFin}
          abandons={s.abandons}
          setAbandons={s.setAbandons}
          diveId={s.currentDiveId}
          renderState={{ checked: s.checked, comments: s.comments }}
        />
      );
    case 'archive':
      return (
        <ScreenArchive
          answers={s.answers}
          palanquees={s.palanquees}
          divers={divers}
          pressions={s.pressions}
          realises={s.realises}
          heuresDebut={s.heuresDebut}
          departs={s.departs}
          heuresFin={s.heuresFin}
          abandons={s.abandons}
          checked={s.checked}
          comments={s.comments}
          onStartNew={() => actions.startPreparation()}
          onArchiveDone={() => s.setArchiveDone(true)}
          onBackToDive={async () => {
            // Archivage refusé : retirer le statut de la file avant de
            // déverrouiller (sinon la 1re auto-sauvegarde archiverait).
            if (!s.currentDiveId || !(await api.dives.cancelArchive(s.currentDiveId))) return false;
            s.setArchiveDone(false);
            s.setPlongeeFigee(false);
            onNavigate('fiche');
            return true;
          }}
          diveId={s.currentDiveId}
        />
      );
    default:
      return null;
  }
}

interface AdminScreenProps {
  screen: string;
  directory: Directory;
  user: User;
  onNavigate: (screen: string) => void;
}

function AdminScreen({ screen, directory, user, onNavigate }: AdminScreenProps) {
  const { divers, setDivers, diversLoaded, sites, setSites, sitesLoaded, refreshDiversAndSites } = directory;
  switch (screen) {
    case 'archives':
      return <ScreenArchives />;
    case 'admin-divers':
      return (
        <ScreenAdminDivers divers={divers} setDivers={setDivers} diversLoaded={diversLoaded} onNavigate={onNavigate} />
      );
    case 'import-divers':
      return <ScreenImport onNavigate={onNavigate} onImported={refreshDiversAndSites} />;
    case 'admin-sites':
      return <ScreenAdminSites sites={sites} setSites={setSites} sitesLoaded={sitesLoaded} />;
    case 'admin-users':
      return isSuperAdmin(user) ? <ScreenAdminUsers /> : null;
    case 'club':
      return <ScreenClub onNavigate={onNavigate} />;
    case 'stats':
      return <ScreenStats onNavigate={onNavigate} />;
    case 'account':
      return <ScreenAccount onNavigate={onNavigate} />;
    default:
      return null;
  }
}

type ScreenRouterProps = DiveStepScreenProps & Pick<AdminScreenProps, 'user'>;

export function ScreenRouter(props: ScreenRouterProps) {
  const { screen, actions, onNavigate } = props;
  if (screen === 'home') {
    return (
      <ScreenHome
        onNavigate={onNavigate}
        onNew={actions.startPreparation}
        onLoadDive={actions.loadDive}
        onStartExecution={actions.startExecution}
        onDeleteDive={actions.deleteDive}
        onClone={actions.cloneDive}
        onCloneH3={actions.clonePreparedH3}
      />
    );
  }
  if (ADMIN_SCREENS.includes(screen)) {
    return (
      <Suspense fallback={<p role="status">Chargement…</p>}>
        <AdminScreen {...props} />
      </Suspense>
    );
  }
  const { user: _user, ...stepProps } = props;
  return <DiveStepScreen {...stepProps} />;
}
