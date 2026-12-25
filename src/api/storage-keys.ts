// DP Assistant — Clés localStorage / IndexedDB centralisées.
//
// Toutes les clés de stockage client doivent passer par ce module pour éviter
// la dérive (typos, duplication, oubli de migration). Préfixe `dp-` pour ne
// pas collisionner avec d'autres apps servies sur le même domaine.

export const STORAGE_KEYS = Object.freeze({
  // Auth snapshot (auth-context.tsx) — fallback offline
  LAST_USER: 'dp-last-user',
  // Pre-cache annuaire (auth-context.tsx, src/app/hooks/use-directory.ts) — bootstrap offline rapide
  CACHE_DIVERS: 'dp-cache-divers',
  CACHE_SITES: 'dp-cache-sites',
  // Brouillon legacy v1 (supprimé en boot — kept ici pour le cleanup)
  LEGACY_V1: 'dp-assistant-v1',
  // Préférence UI : avertissement météo déjà vu
  METEO_SEEN: 'dp-meteo-warned',
  // Préférence UI : visite guidée déjà vue
  TOUR_SEEN: 'dp-tour-seen',
  // Club courant (src/api/club-header.ts) — en-tête X-DP-Club des items d'outbox
  CLUB_ID: 'dp-club-id',
  // Identifiant aléatoire de l'appareil (src/offline/device-id.ts)
  DEVICE_ID: 'dp-device-id',
  // Dernier GET /api/club (src/club/club-context.tsx) — rôle et droits hors ligne
  CLUB_SNAPSHOT: 'dp-club',
  // Jeton d'invitation lu dans #invitation=… (sessionStorage, src/club/invitation.ts)
  INVITATION: 'dp-invitation',
  // Préférence de l'appareil : copie des PDF archivés dans Google Drive
  // ('off' = jamais proposée ; absent = activée). src/api/drive-preference.ts
  DRIVE_EXPORT: 'dp-drive-export',
});

// Cookies (non localStorage mais regroupés ici pour cohérence)
export const COOKIE_KEYS = Object.freeze({
  SESSION: 'dp_session',
  CSRF: 'dp_csrf',
});

// TTL communs (en ms)
export const TTL = Object.freeze({
  LAST_USER_MAX_AGE: 7 * 24 * 3600 * 1000, // aligné sur la TTL session backend
  DRIVE_TOKEN: 55 * 60 * 1000, // 5 min de marge avant expiration GIS
});
