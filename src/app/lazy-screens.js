// DP Assistant — Écrans d'administration, chargés à part du démarrage.
//
// Les étapes d'une plongée (accueil, profil, palanquées, check-list, fiche,
// archivage) restent dans app.js : en mer, rien de ce qui sert à suivre une
// plongée ne doit dépendre d'un second téléchargement.

import { lazy } from 'react';

const LOADERS = {
  account: () => import('../screens/screen-account.jsx'),
  adminDivers: () => import('../screens/screen-admin-divers.jsx'),
  adminSites: () => import('../screens/screen-admin-sites.jsx'),
  adminUsers: () => import('../screens/screen-admin-users.jsx'),
  archives: () => import('../screens/screen-archives.jsx'),
  club: () => import('../screens/club/screen-club.jsx'),
  import: () => import('../screens/import/screen-import.jsx'),
  stats: () => import('../screens/stats/screen-stats.jsx'),
};

const screen = (key, name) => lazy(() => LOADERS[key]().then((m) => ({ default: m[name] })));

export const ScreenAccount = screen('account', 'ScreenAccount');
export const ScreenAdminDivers = screen('adminDivers', 'ScreenAdminDivers');
export const ScreenAdminSites = screen('adminSites', 'ScreenAdminSites');
export const ScreenAdminUsers = screen('adminUsers', 'ScreenAdminUsers');
export const ScreenArchives = screen('archives', 'ScreenArchives');
export const ScreenClub = screen('club', 'ScreenClub');
export const ScreenImport = screen('import', 'ScreenImport');
export const ScreenStats = screen('stats', 'ScreenStats');

/**
 * Charge tous les écrans d'avance : une mise à jour publiée pendant que
 * l'application est ouverte, ou une perte de réseau, ne peut plus en priver.
 * @returns {Promise<PromiseSettledResult<unknown>[]>}
 */
export function preloadScreens() {
  return Promise.allSettled(Object.values(LOADERS).map((load) => load()));
}
