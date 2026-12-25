// DP Assistant — Globaux posés par public/inline-boot.js et événements internes.

import type { StoreName } from './offline/types.ts';

interface OutboxChange {
  op?: string;
  kind?: string;
  id?: string;
  count?: number;
  clubId?: string | null;
}

declare global {
  interface Window {
    GOOGLE_CLIENT_ID?: string;
    /** Jeton Google Drive personnel, gardé en mémoire seulement. */
    dp_driveToken?: { access_token: string; expires_at: number } | null;
    __gmapsLoaded?: boolean;
    /** Nom du dernier lieu choisi dans la recherche de la carte. */
    __lastPlaceName?: string | null;
  }

  interface WindowEventMap {
    'dp:netchange': CustomEvent<{ online: boolean; reason?: string }>;
    'dp:outboxChanged': CustomEvent<OutboxChange>;
    'dp:dataChanged': CustomEvent<{ store: StoreName }>;
    'dp:diveSynced': CustomEvent<{ client_uuid: string; server_id: string }>;
    'dp:diveReplaced': CustomEvent<{ client_uuid: string }>;
    'dp:saveState': CustomEvent<{ ok: boolean }>;
    'dp:storageError': CustomEvent<{ store: StoreName; message: string }>;
    'dp:syncDone': CustomEvent<{ at: string }>;
    'dp:syncTrigger': CustomEvent<{ reason: string }>;
    'dp:sw': CustomEvent<{ type?: string }>;
    'dp:clubNotMember': CustomEvent<{ clubId: string | null }>;
    'dp:clubChanged': CustomEvent<{ from: string; to: string }>;
    'dp:authExpired': CustomEvent<{ path: string }>;
    'dp:drivePrefChanged': CustomEvent<{ on: boolean }>;
  }
}
