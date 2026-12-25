// DP Assistant — Types de la couche hors ligne (aucun code exécutable).

import type { Dive, Diver, Site } from '../domain/types.ts';

export type StoreName = 'outbox' | 'divers' | 'sites' | 'archives' | 'dives' | 'meta';

export type OutboxKind = `${'dive' | 'diver' | 'site'}.${'create' | 'update' | 'delete'}`;

export interface OutboxPayload {
  client_uuid?: string;
  id?: string;
  /** dive.update : champs modifiés. */
  patch?: Partial<Dive>;
  status?: Dive['status'];
  started_at?: string | null;
  closed_at?: string | null;
  render_state?: Dive['render_state'];
  [field: string]: unknown;
}

export interface OutboxItem {
  id: string;
  kind: OutboxKind;
  payload: OutboxPayload;
  club_id: string | null;
  attempts: number;
  lastError: string | null;
  errorCode?: string | null;
  nextRetryAt: number;
  createdAt: number;
  status: 'pending' | 'inflight' | 'review';
}

/** Action sur une plongée : l'identifiant client y est toujours. */
export interface DiveItem extends OutboxItem {
  payload: OutboxPayload & { client_uuid: string };
}

/** Action sur l'annuaire (plongeur, site) : l'identifiant y est toujours. */
export interface DirectoryItem extends OutboxItem {
  payload: OutboxPayload & { id: string };
}

export type OutboxHandler = (item: OutboxItem) => Promise<void>;

/** Curseurs de synchronisation (`meta` / 'sync') : horodatages serveur. */
export interface SyncCursors {
  divers?: string | null;
  sites?: string | null;
  dives?: string | null;
  lastSyncAt?: string;
}

/** Fiches commencées non envoyées, scellées avant une purge (dive-vault.ts). */
export interface VaultEntry {
  owner: string | number | null;
  dive: LocalDive | null;
  items: OutboxItem[];
  sealedAt: number;
}

/** Plongée du store local : `id` serveur absent tant qu'elle n'est pas envoyée. */
export type LocalDive = Partial<Dive>;

export interface StoreRows {
  outbox: OutboxItem;
  divers: Diver;
  sites: Site;
  archives: LocalDive;
  dives: LocalDive;
  /** Curseurs, club, propriétaire, coffre : valeurs hétérogènes, réduites à la lecture. */
  meta: unknown;
}

export interface OfflineStore {
  get<S extends StoreName>(store: S, key: string): Promise<StoreRows[S] | null>;
  put<S extends StoreName>(store: S, key: string, value: StoreRows[S]): Promise<unknown>;
  del(store: StoreName, key: string): Promise<unknown>;
  all<S extends StoreName>(store: S): Promise<StoreRows[S][]>;
  allKeys(store: StoreName): Promise<string[]>;
  clear(store: StoreName): Promise<unknown>;
}

/** Requête JSON vers l'API, en-têtes de club compris : renvoie `data`. */
export type HttpSend = <T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  clubId?: string | null,
) => Promise<T>;

export type { Outbox } from './outbox.ts';
