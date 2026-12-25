// DP Assistant — Réponses de l'API (docs/api-club.md). Aucun code exécutable.

import type { Dive, DiveDocument, Diver, DocumentType, Site } from '../domain/types.ts';
import type { LoadEntry } from '../domain/pf/pf-quota.ts';

export type Role = 'responsable' | 'dp' | 'encadrant' | 'lecture';

/** Erreur HTTP portant le statut et le code stable du serveur. */
export interface ApiError extends Error {
  status?: number;
  code?: string | null;
  /** Corps JSON complet de la réponse refusée. */
  responseBody?: { code?: string; duplicate?: boolean; data?: { duplicate?: boolean } };
}

export interface User {
  id: number;
  email: string;
  nom?: string | null;
  prenom?: string | null;
  avatar_url?: string | null;
  role?: string;
  club_id?: string | null;
  club_role?: Role | null;
  club_count?: number;
  club_nom?: string | null;
  club_numero?: string | null;
  club_siret?: string | null;
  club_jurisdiction?: string | null;
  structure_type?: string | null;
  president_prenom?: string | null;
  president_nom?: string | null;
  president_tel?: string | null;
  urgence_defaut?: string | null;
  created_at?: string | null;
  last_login?: string | null;
}

export interface UserStats extends User {
  nb_divers?: number;
  nb_sites?: number;
  nb_fiches?: number;
}

export interface ClubFields {
  nom?: string;
  numero_ffessm?: string;
  siret?: string;
  structure_type?: string | null;
  jurisdiction?: string;
  president_prenom?: string | null;
  president_nom?: string | null;
  president_tel?: string | null;
  urgence_defaut?: string | null;
}

export interface Club extends ClubFields {
  id: string;
  nom: string;
}

export interface ClubDrive {
  configured?: boolean;
  linked?: boolean;
  status?: 'linked' | 'error' | null;
  account?: string | null;
  error?: string | null;
  linked_at?: string | null;
  pending: number;
  late: number;
  done: number;
}

export interface ClubCounts {
  members: number;
  divers: number;
  sites: number;
  dives: number;
  dives_archived: number;
  join_requests?: number | null;
}

export interface ClubInfo {
  club: Club;
  role: Role;
  permissions?: Record<string, boolean>;
  counts?: ClubCounts;
  drive?: ClubDrive;
  clubs_count?: number;
  removed_empty_clubs?: number;
}

export interface Membership {
  club_id: string;
  nom: string;
  numero_ffessm?: string;
  role: Role;
  current?: boolean;
  joined_at?: string | null;
  members_count?: number;
}

export interface Memberships {
  current_club_id: string | null;
  clubs: Membership[];
}

export interface Member {
  user_id: number;
  /** Visible du responsable et de l'intéressé. */
  email: string | null;
  nom?: string | null;
  prenom?: string | null;
  role: Role;
  avatar_url?: string | null;
  joined_at?: string | null;
  last_seen_at?: string | null;
  is_me: boolean;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  status: string;
  expires_at?: string | null;
  accepted_at?: string | null;
  created_at?: string | null;
  invited_by?: number | null;
}

/** Réponse à la création : seule occurrence du jeton en clair. */
export interface CreatedInvitation extends Invitation {
  token: string;
  url: string;
}

export interface InvitationPreview {
  club_id: string;
  club_nom: string;
  role: Role;
  email: string;
  status: string;
  expires_at?: string | null;
  email_matches: boolean;
  already_member: boolean;
}

export interface JoinRequest {
  id: string;
  user_id: number;
  email?: string | null;
  nom?: string | null;
  prenom?: string | null;
  avatar_url?: string | null;
  message?: string | null;
  created_at?: string | null;
}

/** Demande vue par le demandeur. */
export interface OwnJoinRequest {
  id: string;
  club_id: string;
  club_nom: string;
  status: string;
  role?: Role | null;
  message?: string | null;
  created_at?: string | null;
  decided_at?: string | null;
}

/** Fiches conservées un an par un club supprimé (A322-72). */
export interface RetainedFiches {
  fiches: number;
  until: string | null;
}

export interface ClubDeleted {
  deleted: boolean;
  club_id: string;
  retained: RetainedFiches;
  message?: string | null;
}

export interface AccountDeleted {
  deleted: boolean;
  /** Fiches conservées dans les clubs supprimés avec le compte. */
  retained: RetainedFiches & { clubs?: number };
  message?: string | null;
}

/** Marées du jour au port le plus proche (SHOM). */
export interface Tide {
  harbor: string;
  date: string;
  tides: string;
}

/** Club trouvé dans l'annuaire. */
export interface ClubSearchResult {
  club_id: string;
  nom: string;
  numero_ffessm?: string | null;
  structure_type?: string | null;
  jurisdiction?: string | null;
  members_count?: number;
  is_member?: boolean;
  pending_request_id?: string | null;
}

export interface ClubAlert {
  diver_id: string;
  nom: string;
  prenom: string;
  type: string;
  severity: 'error' | 'warning' | 'info';
  date: string | null;
  days: number | null;
  season?: string;
  age?: number;
}

export interface ClubAlerts {
  season: string;
  days: number;
  counts: Record<string, number>;
  items: ClubAlert[];
}

export interface DiverStats {
  diver_id: string;
  nom: string;
  prenom: string;
  licence?: string | null;
  plongees: number;
  dp: number;
  heures: number;
}

export interface ClubStats {
  from: string;
  to: string;
  plongees: number;
  palanquees: number;
  palanquees_par_type: Record<string, number>;
  plongees_par_type: Record<string, number>;
  plongeurs_distincts: number;
  baptemes: number;
  participations: number;
  heures_cumulees: number;
  par_plongeur: DiverStats[];
}

export interface Period {
  from?: string;
  to?: string;
}

export type { DiveDocument, DocumentType };

export interface DiveDocuments {
  dive_id: string;
  status: Dive['documents_status'];
  updated_at?: string | null;
  documents: DiveDocument[];
}

export interface BlobFile {
  blob: Blob;
  filename: string;
}

/** Accusé de réception d'une écriture de plongée. */
export interface DiveAck {
  id: string;
  revision?: number;
  duplicate?: boolean;
}

export type DiveInput = Partial<Dive> & { device_id?: string; base_revision?: number };
export type DiverInput = Partial<Diver> & Record<string, unknown>;
export type SiteInput = Partial<Site> & Record<string, unknown>;

/** Plongées : méthodes réseau et celles posées par la couche hors ligne. */
export interface DivesApi {
  list: () => Promise<Dive[]>;
  get: (id: string) => Promise<Dive>;
  dayLoad: (date: string, exclude?: string | null) => Promise<{ date: string; entries: LoadEntry[] }>;
  create: (data: DiveInput) => Promise<Partial<Dive>>;
  update: (id: string, patch: DiveInput) => Promise<Partial<Dive>>;
  delete: (id: string) => Promise<unknown>;
  pushNow: (id: string, patch: DiveInput) => Promise<DiveAck>;
  documents: (id: string) => Promise<DiveDocuments>;
  downloadDocument: (id: string, type: DocumentType) => Promise<BlobFile>;
  regenerateDocuments: (id: string) => Promise<DiveDocuments>;
}

/** Ajouts de decorateApiForOffline (src/offline/offline-api.ts), au démarrage. */
export interface OfflineDivesApi extends DivesApi {
  listArchived: () => Promise<Dive[]>;
  listActive: () => Promise<Dive[]>;
  getRemote: (id: string) => Promise<Dive>;
  pendingDrive: () => Promise<Dive[]>;
  cancelArchive: (clientUuid: string) => Promise<boolean>;
  markDriveDone: (clientUuid: string, driveLink: string) => Promise<unknown>;
}

/** Annuaire (plongeurs, sites) : mêmes opérations. */
export interface DirectoryApi<Row> {
  list: () => Promise<Row[]>;
  create: (data: Partial<Row>) => Promise<Row>;
  update: (id: string, data: Partial<Row>) => Promise<Row>;
  delete: (id: string) => Promise<unknown>;
}
