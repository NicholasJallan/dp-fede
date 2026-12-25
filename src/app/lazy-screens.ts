// DP Assistant — Écrans d'administration, chargés à part du démarrage.
//
// Les étapes d'une plongée (accueil, profil, palanquées, check-list, fiche,
// archivage) restent dans app.js : en mer, rien de ce qui sert à suivre une
// plongée ne doit dépendre d'un second téléchargement.

import { lazy } from 'react';

const LOADERS = {
  account: () => import('../screens/screen-account.tsx'),
  adminDivers: () => import('../screens/screen-admin-divers.tsx'),
  adminSites: () => import('../screens/screen-admin-sites.tsx'),
  adminUsers: () => import('../screens/screen-admin-users.tsx'),
  archives: () => import('../screens/screen-archives.tsx'),
  club: () => import('../screens/club/screen-club.tsx'),
  import: () => import('../screens/import/screen-import.tsx'),
  stats: () => import('../screens/stats/screen-stats.tsx'),
};

export const ScreenAccount = lazy(() => LOADERS.account().then((m) => ({ default: m.ScreenAccount })));
export const ScreenAdminDivers = lazy(() => LOADERS.adminDivers().then((m) => ({ default: m.ScreenAdminDivers })));
export const ScreenAdminSites = lazy(() => LOADERS.adminSites().then((m) => ({ default: m.ScreenAdminSites })));
export const ScreenAdminUsers = lazy(() => LOADERS.adminUsers().then((m) => ({ default: m.ScreenAdminUsers })));
export const ScreenArchives = lazy(() => LOADERS.archives().then((m) => ({ default: m.ScreenArchives })));
export const ScreenClub = lazy(() => LOADERS.club().then((m) => ({ default: m.ScreenClub })));
export const ScreenImport = lazy(() => LOADERS.import().then((m) => ({ default: m.ScreenImport })));
export const ScreenStats = lazy(() => LOADERS.stats().then((m) => ({ default: m.ScreenStats })));

/**
 * Charge tous les écrans d'avance : une mise à jour publiée pendant que
 * l'application est ouverte, ou une perte de réseau, ne peut plus en priver.
 */
export function preloadScreens(): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled(Object.values(LOADERS).map((load) => load()));
}
