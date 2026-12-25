// DP Assistant — Drive du club relié ? Alors le serveur y dépose les fiches :
// plus aucune copie personnelle à proposer sur l'appareil.

import { useDriveExport } from '../api/drive-preference.js';
import { useClub } from './club-context.jsx';

export function useClubDrive() {
  return useClub().info?.drive || null;
}

/** [copie personnelle active, modifier] : sans objet quand le Drive du club est relié. */
export function usePersonalDriveCopy() {
  const [on, setOn] = useDriveExport();
  const clubDrive = useClubDrive();
  return [on && !clubDrive?.linked, setOn];
}
