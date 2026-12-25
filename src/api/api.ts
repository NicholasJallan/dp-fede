// DP Assistant — API fetch wrapper
// Reads CSRF token via getCsrfToken (./google-drive.ts) and attaches
// it as a header on state-changing requests.
//
// Club : chaque requête métier porte `X-DP-Club: <club courant>` (comme
// l'outbox) — la réponse concerne le club affiché, jamais un autre choisi
// côté serveur entre-temps. Exceptions : /auth/* (session et découverte du
// club courant). 403 CLUB_NOT_MEMBER → événement dp:clubNotMember : l'app
// resynchronise son club courant (src/club/club-context.tsx).
//
// `api` est un singleton partagé : src/offline/offline-api.ts le décore en
// place au démarrage (src/app/bootstrap.ts) avant tout usage.

import type { Diver, Site } from '../domain/types.ts';
import type {
  AccountDeleted,
  ApiError,
  BlobFile,
  ClubAlerts,
  ClubDeleted,
  ClubDrive,
  ClubFields,
  ClubInfo,
  ClubSearchResult,
  ClubStats,
  CreatedInvitation,
  DirectoryApi,
  DocumentType,
  Invitation,
  InvitationPreview,
  JoinRequest,
  Member,
  Memberships,
  OfflineDivesApi,
  OwnJoinRequest,
  Period,
  Role,
  Tide,
  User,
  UserStats,
} from './types.ts';
import type { ImportReport } from '../club/import-report.ts';

interface ApiOptions extends Omit<RequestInit, 'body' | 'headers'> {
  body?: unknown;
  /** Envoi multipart : le navigateur pose lui-même le Content-Type. */
  form?: FormData;
  headers?: Record<string, string>;
}
import { getCsrfToken } from './google-drive.ts';
import { notifyIfAuthExpired } from './auth-events.ts';
import { filenameFromDisposition } from './download.ts';
import { clubHeaders, getCurrentClubId } from './club-header.ts';
import { REQUEST_TIMEOUT_MS, timeoutSignal } from './fetch-timeout.ts';

// Génération PDF (mPDF sur le Pi) et import CSV : plus longs qu'une requête JSON.
const SLOW_REQUEST_TIMEOUT_MS = 90_000;

const API_BASE = '/api';
const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
const enc = encodeURIComponent;

// Routes sans en-tête de club : session et découverte du club courant.
const NO_CLUB_HEADER = /^\/auth\//;

// Erreur HTTP portant le statut et le code stable du serveur (403
// CLUB_NOT_MEMBER, 409 LAST_RESPONSABLE…, cf. docs/api-club.md).
function httpError(message: string, status: number, code: string | null = null): ApiError {
  return Object.assign(new Error(message), { status, ...(code && { code }) });
}

// En-tête du club courant pour `path` (et club ciblé, pour le signalement).
function clubScope(path: string) {
  const clubId = NO_CLUB_HEADER.test(path) ? null : getCurrentClubId();
  return { clubId, headers: clubHeaders(clubId) };
}

// Échec HTTP : session expirée, club quitté, puis erreur levée.
function failure(res: Response, path: string, clubId: string | null, message: string, code: string | null) {
  notifyIfAuthExpired(res.status, path);
  if (res.status === 403 && code === 'CLUB_NOT_MEMBER') {
    window.dispatchEvent(new CustomEvent('dp:clubNotMember', { detail: { clubId } }));
  }
  return httpError(message, res.status, code);
}

async function errorBody(res: Response): Promise<{ message: string; code: string | null }> {
  const text = await res.text().catch(() => '');
  try {
    const j = JSON.parse(text);
    if (j?.error) return { message: j.error, code: j.code || null };
  } catch {
    /* corps non JSON */
  }
  return { message: text.trim().slice(0, 300) || `HTTP ${res.status}`, code: null };
}

// options.form (FormData) : envoi multipart, le navigateur pose lui-même
// le Content-Type (frontière) — sert à l'import CSV, octets bruts conservés
// pour la détection d'encodage côté serveur.
async function apiFetch<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const { form, body, headers: extra, ...rest } = options;
  const method = (options.method || 'GET').toUpperCase();
  const scope = clubScope(path);
  const headers: Record<string, string> = {
    ...(form ? {} : { 'Content-Type': 'application/json' }),
    ...scope.headers,
    ...(extra || {}),
  };

  if (WRITE_METHODS.includes(method)) {
    headers['X-CSRF-Token'] = getCsrfToken();
  }

  const res = await fetch(API_BASE + path, {
    ...rest,
    method,
    headers,
    credentials: 'include',
    cache: 'no-store',
    signal: timeoutSignal(form ? SLOW_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS, rest.signal),
    body: form || (body != null ? JSON.stringify(body) : undefined),
  });

  const json = await res.json().catch(() => ({ ok: false, error: 'Réponse invalide' }));

  if (!json.ok) {
    throw failure(res, path, scope.clubId, json.error || `HTTP ${res.status}`, json.code || null);
  }

  return json.data;
}

// Fichier binaire (PDF archivé, CSV) : { blob, filename }.
async function apiBlob(path: string, fallbackName: string): Promise<BlobFile> {
  const scope = clubScope(path);
  const res = await fetch(API_BASE + path, {
    credentials: 'include',
    cache: 'no-store',
    headers: scope.headers,
    signal: timeoutSignal(SLOW_REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const { message, code } = await errorBody(res);
    throw failure(res, path, scope.clubId, message, code);
  }
  return {
    blob: await res.blob(),
    filename: filenameFromDisposition(res.headers.get('Content-Disposition'), fallbackName),
  };
}

function query(params: Record<string, string | number | null | undefined>) {
  const qs = Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${enc(k)}=${enc(String(v))}`)
    .join('&');
  return qs ? `?${qs}` : '';
}

// Import de l'annuaire (docs/import-plongeurs.md) : simulation puis application.
function importDivers(file: File, { dryRun = true, profile = 'auto' } = {}) {
  const form = new FormData();
  form.append('file', file, file.name || 'plongeurs.csv');
  form.append('profile', profile);
  if (dryRun) form.append('dry_run', '1');
  return apiFetch<ImportReport>(`/divers/import${dryRun ? '?dry_run=1' : ''}`, { method: 'POST', form });
}

const CONFIRM_DELETE = { confirm: 'SUPPRIMER' };

// Génère un PDF côté serveur (mPDF) depuis les données de la plongée en base.
// type : 'fiche' | 'checklist'. Retourne un Blob.
async function fetchPdfBlob(diveId: string, type: DocumentType = 'fiche'): Promise<Blob> {
  const scope = clubScope('/pdf/fiche');
  const res = await fetch(`${API_BASE}/pdf/fiche`, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': getCsrfToken(),
      ...scope.headers,
    },
    body: JSON.stringify({ dive_id: diveId, type }),
    signal: timeoutSignal(SLOW_REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const { message, code } = await errorBody(res);
    throw failure(res, '/pdf/fiche', scope.clubId, `PDF ${type} — HTTP ${res.status} : ${message}`, code);
  }
  return await res.blob();
}

const POST = (body: unknown = {}): ApiOptions => ({ method: 'POST', body });
const PATCH = (body: unknown): ApiOptions => ({ method: 'PATCH', body });
const PUT = (body: unknown): ApiOptions => ({ method: 'PUT', body });
const DELETE = (body: unknown = {}): ApiOptions => ({ method: 'DELETE', body });

function directoryApi<Row>(path: string): DirectoryApi<Row> {
  return {
    list: () => apiFetch(path),
    create: (row) => apiFetch(path, POST(row)),
    update: (id, row) => apiFetch(`${path}/${id}`, PUT(row)),
    delete: (id) => apiFetch(`${path}/${id}`, DELETE()),
  };
}

const auth = {
  google: (credential: string) => apiFetch<User>('/auth/google', POST({ credential })),
  me: () => apiFetch<User | null>('/auth/me'),
  logout: () => apiFetch('/auth/logout', POST()),
  update: (data: Record<string, unknown>) => apiFetch<User>('/auth/account', PATCH(data)),
};

const users = {
  list: () => apiFetch<User[]>('/users'),
  stats: () => apiFetch<UserStats[]>('/users/stats'),
  setRole: (id: User['id'], role: string) => apiFetch(`/users/${id}/role`, PATCH({ role })),
  delete: (id: User['id']) => apiFetch(`/users/${id}`, DELETE()),
};

const dives: Omit<OfflineDivesApi, OfflineOnly> = {
  list: () => apiFetch('/dives'),
  get: (id) => apiFetch(`/dives/${id}`),
  // Charge du jour (Polynésie, art. 5) : plongées du club à cette date, hors plongée courante.
  dayLoad: (date, exclude) => apiFetch(`/dives/day-load?date=${enc(date)}&exclude=${enc(exclude || '')}`),
  create: (data) => apiFetch('/dives', POST(data)),
  update: (id, patch) => apiFetch(`/dives/${id}`, PATCH(patch)),
  delete: (id) => apiFetch(`/dives/${id}`, DELETE()),
  // Envoi réseau immédiat, sans passer par l'outbox (non décoré par
  // src/offline/offline-api.ts) : utilisé juste avant une génération PDF serveur.
  pushNow: (id, patch) => apiFetch(`/dives/${id}`, PATCH(patch)),
  // PDF archivés par le club (A322-72) : id serveur ou client_uuid.
  documents: (id) => apiFetch(`/dives/${enc(id)}/documents`),
  downloadDocument: (id, type) => apiBlob(`/dives/${enc(id)}/documents/${enc(type)}`, `${type}.pdf`),
  regenerateDocuments: (id) => apiFetch(`/dives/${enc(id)}/documents`, POST()),
};

/** Méthodes posées au démarrage par decorateApiForOffline, avant tout usage. */
type OfflineOnly = 'listArchived' | 'listActive' | 'getRemote' | 'pendingDrive' | 'cancelArchive' | 'markDriveDone';

const club = {
  get: () => apiFetch<ClubInfo>('/club'),
  update: (fields: ClubFields) => apiFetch<ClubInfo>('/club', PATCH(fields)),
  delete: () => apiFetch<ClubDeleted>('/club', DELETE(CONFIRM_DELETE)),
  memberships: () => apiFetch<Memberships>('/club/memberships'),
  switch: (clubId: string) => apiFetch<ClubInfo>('/club/switch', POST({ club_id: clubId })),
  members: () => apiFetch<{ members: Member[]; invitations: Invitation[] }>('/club/members'),
  setRole: (userId: Member['user_id'], role: Role) => apiFetch(`/club/members/${enc(userId)}`, PATCH({ role })),
  removeMember: (userId: Member['user_id']) => apiFetch(`/club/members/${enc(userId)}`, DELETE()),
  invitations: {
    list: () => apiFetch<Invitation[]>('/club/invitations'),
    create: ({ email, role }: { email: string; role: Role }) =>
      apiFetch<CreatedInvitation>('/club/invitations', POST({ email, role })),
    revoke: (id: string) => apiFetch(`/club/invitations/${enc(id)}`, DELETE()),
    preview: (token: string) => apiFetch<InvitationPreview>('/club/invitations/preview', POST({ token })),
    accept: (token: string) => apiFetch<ClubInfo>('/club/invitations/accept', POST({ token })),
  },
  // Demandes d'adhésion au club courant (responsable).
  joinRequests: {
    list: () => apiFetch<{ requests: JoinRequest[] }>('/club/join-requests'),
    accept: (id: string, role: Role) => apiFetch(`/club/join-requests/${enc(id)}/accept`, POST({ role })),
    refuse: (id: string) => apiFetch(`/club/join-requests/${enc(id)}/refuse`, POST()),
  },
  // Google Drive du club : dépôt des fiches par le serveur.
  drive: {
    link: (code: string) => apiFetch<ClubDrive>('/club/drive', POST({ code })),
    unlink: () => apiFetch<ClubDrive>('/club/drive', DELETE()),
    retry: () => apiFetch<ClubDrive>('/club/drive/retry', POST()),
  },
  alerts: (days = 30) => apiFetch<ClubAlerts>(`/club/alerts${query({ days })}`),
  stats: ({ from, to }: Period = {}) => apiFetch<ClubStats>(`/club/stats${query({ from, to })}`),
  statsCsv: ({ from, to }: Period = {}) =>
    apiBlob(`/club/stats${query({ from, to, format: 'csv' })}`, 'statistiques.csv'),
};

// Annuaire des clubs : recherche, création, demandes d'adhésion (côté demandeur).
const clubs = {
  search: (q = '') => apiFetch<{ clubs: ClubSearchResult[] }>(`/clubs${query({ q: q || undefined })}`),
  create: (fields: ClubFields) => apiFetch<ClubInfo>('/clubs', POST(fields)),
  requestJoin: (clubId: string, message: string | null) =>
    apiFetch<OwnJoinRequest>(`/clubs/${enc(clubId)}/join-requests`, POST({ message: message || null })),
  myRequests: () => apiFetch<{ requests: OwnJoinRequest[] }>('/clubs/join-requests'),
  cancelRequest: (id: string) => apiFetch(`/clubs/join-requests/${enc(id)}`, DELETE()),
};

export const api = {
  auth,
  // Import non décoré par l'offline : il exige le réseau (rapport serveur).
  divers: { ...directoryApi<Diver>('/divers'), import: importDivers },
  sites: directoryApi<Site>('/sites'),
  users,
  dives: dives as OfflineDivesApi,
  club,
  clubs,
  account: {
    export: () => apiFetch('/account/export'),
    delete: () => apiFetch<AccountDeleted>('/account', DELETE(CONFIRM_DELETE)),
  },
  pdf: {
    blob: fetchPdfBlob,
  },
  proxy: {
    maree: (lat: number, lng: number, date: string) =>
      apiFetch<Tide>(`/proxy/maree?lat=${enc(lat)}&lng=${enc(lng)}&date=${enc(date)}`),
  },
};

export type Api = typeof api;
