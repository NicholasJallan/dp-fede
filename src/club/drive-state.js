// @ts-check
// DP Assistant — Cycle de vie affiché d'une plongée, jusqu'au Google Drive du
// club : préparée → en plongée → archivée → déposée sur Drive. Pur.

/** @typedef {{ status?: string, drive_status?: string|null, drive_link?: string|null, documents_status?: string|null }} DiveState */
/** @typedef {{ linked?: boolean, status?: string|null, pending?: number, late?: number }} DriveInfo */

const STAGES = [
  { id: 'prepared', label: 'Préparée' },
  { id: 'in_progress', label: 'En plongée' },
  { id: 'archived', label: 'Archivée' },
  { id: 'deposited', label: 'Déposée sur Drive' },
];

/**
 * @param {DiveState} dive
 * @returns {boolean}
 */
export function isDeposited(dive) {
  return dive.drive_status === 'ok' || (!!dive.drive_link && dive.drive_status !== 'pending');
}

/**
 * Étapes de la plongée ; la dernière n'existe que si un Drive reçoit les fiches.
 * @param {DiveState} dive
 * @param {boolean} hasDrive
 * @returns {{ id: string, label: string, state: 'done'|'current'|'todo' }[]}
 */
export function diveCycle(dive, hasDrive) {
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

/**
 * Drive du club à surveiller : accès retiré, ou dépôts qui échouent.
 * @param {DriveInfo|null|undefined} drive
 * @returns {'access'|'late'|null}
 */
export function driveProblem(drive) {
  if (!drive?.linked) return null;
  if (drive.status === 'error') return 'access';
  return (drive.late || 0) > 0 ? 'late' : null;
}
