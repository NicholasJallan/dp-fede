// DP Assistant — Amorçage des services non-React, avant le premier rendu.
//
// Ordre (identique à l'ancien chargement par <script>) :
//   1. détecteur réseau (net.ts) : écouteurs + ping initial ;
//   2. décoration offline-first de `api` (offline-api.ts) — AVANT tout usage ;
//   3. démarrage de l'orchestrateur de sync au tick suivant ;
//   4. lien d'invitation (#invitation=…) mis de côté et retiré de l'adresse ;
//   5. écrans d'administration chargés en arrière-plan, une fois au repos.

import { api } from '../api/api.ts';
import { startNetMonitor } from '../offline/net.ts';
import { decorateApiForOffline } from '../offline/offline-api.ts';
import { sync } from '../offline/sync.ts';
import { captureInvitationFromUrl } from '../club/invitation.ts';
import { preloadScreens } from './lazy-screens.ts';

const PRELOAD_DELAY_MS = 3000;

let _booted = false;

export function bootstrap() {
  if (_booted) return;
  _booted = true;
  startNetMonitor();
  decorateApiForOffline(api);
  setTimeout(() => sync.start(), 0);
  captureInvitationFromUrl();
  setTimeout(preloadScreens, PRELOAD_DELAY_MS);
}
