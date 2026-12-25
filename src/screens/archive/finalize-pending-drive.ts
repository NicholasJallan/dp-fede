// Dépôt Drive des plongées archivées hors ligne, repris depuis l'accueil.

import type { Answers, Dive } from '../../domain/types.ts';
import { parseJsonField } from '../../app/dive-content.ts';
import { api } from '../../api/api.ts';
import { getDriveToken, isGisAvailable } from '../../api/google-drive.ts';
import { driveGetOrCreateFolder, driveUploadFileOnce } from '../../api/drive-upload.ts';
import { buildFilename } from './archive-payload.ts';

// ---------------------------------------------------------------------------
// finalizePendingDrive — plongées archivées hors ligne dont le PDF + le dépôt
// Drive sont produits a posteriori (appelé depuis l'accueil).
//   archive : entrée offlineStore.dives (synced, !drive_synced, status archived)
// Rendu PDF délégué au serveur (C1.2), dépôt Drive, puis PATCH drive_link.
// ---------------------------------------------------------------------------
export async function finalizePendingDrive(
  archive: Partial<Dive>,
  onProgress?: (step: string) => void,
): Promise<string> {
  if (!isGisAvailable()) throw new Error('Connexion Google indisponible : rechargez la page.');
  if (!archive.server_id) throw new Error('Archive pas encore synchronisée avec le serveur : réessayez plus tard.');
  const answers = parseJsonField<Answers>(archive.answers, {});

  onProgress?.('génération des PDF');
  const fichePdf = await api.pdf.blob(archive.server_id, 'fiche');
  const checklistPdf = await api.pdf.blob(archive.server_id, 'checklist');
  onProgress?.('autorisation Google');
  const token = await getDriveToken({ explicit: false, timeoutMs: 15000 });
  onProgress?.('envoi');
  const folderId = await driveGetOrCreateFolder(token, 'dp-fede');
  const ficheFile = await driveUploadFileOnce(
    token,
    fichePdf,
    buildFilename(answers, 'fiche-securite', archive.site_nom),
    folderId,
  );
  await driveUploadFileOnce(token, checklistPdf, buildFilename(answers, 'checklist', archive.site_nom), folderId);
  onProgress?.('enregistrement');
  await api.dives.markDriveDone(archive.client_uuid || archive.server_id, ficheFile.webViewLink || '');
  return ficheFile.webViewLink || '';
}
