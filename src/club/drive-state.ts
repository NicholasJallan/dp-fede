// DP Assistant — Cycle de vie affiché d'une plongée, jusqu'au Google Drive du
// club : préparée → en plongée → archivée → déposée sur Drive. Pur.

type DiveState = {
  status?: string;
  drive_status?: string | null;
  drive_link?: string | null;
  documents_status?: string | null;
};
type DriveInfo = { linked?: boolean; status?: string | null; pending?: number; late?: number };

const STAGES = [
  { id: 'prepared', label: 'Préparée' },
  { id: 'in_progress', label: 'En plongée' },
  { id: 'archived', label: 'Archivée' },
  { id: 'deposited', label: 'Déposée sur Drive' },
];

export function isDeposited(dive: DiveState): boolean {
  return dive.drive_status === 'ok' || (!!dive.drive_link && dive.drive_status !== 'pending');
}

/** Étapes de la plongée ; la dernière n'existe que si un Drive reçoit les fiches. */
export function diveCycle(
  dive: DiveState,
  hasDrive: boolean,
): { id: string; label: string; state: 'done' | 'current' | 'todo' }[] {
  const stages = hasDrive || isDeposited(dive) ? STAGES : STAGES.slice(0, 3);
  const reached = isDeposited(dive)
    ? stages.length
    : Math.max(
        0,
        STAGES.findIndex((s) => s.id === (dive.status || 'prepared')),
      );
  // « Archivée » est acquise dès la confirmation : l'étape en cours est le dépôt.
  const current = dive.status === 'archived' && !isDeposited(dive) ? 3 : reached;
  return stages.map((s, i) => ({ ...s, state: i < current ? 'done' : i === current ? 'current' : 'todo' }));
}

/** Drive du club à surveiller : accès retiré, ou dépôts qui échouent. */
export function driveProblem(drive: DriveInfo | null | undefined): 'access' | 'late' | null {
  if (!drive?.linked) return null;
  if (drive.status === 'error') return 'access';
  return (drive.late || 0) > 0 ? 'late' : null;
}
