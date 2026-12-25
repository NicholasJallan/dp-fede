// DP Assistant — Types métier partagés (aucun code exécutable).

export type NiveauPlongeur = 'N1' | 'N2' | 'N3' | '' | null;
export type NiveauEncadrant = 'N4' | 'N5' | 'E1' | 'E2' | 'E3' | 'E4' | '' | null;
/** Diplôme ou niveau tenant lieu d'encadrant dans les tableaux. */
export type EnsLevel = 'E1' | 'E2' | 'E3' | 'E4';
/** Aptitude ou fonction tenue dans une palanquée (Code du sport ou Polynésie). */
export type Aptitude = string;
export type Jurisdiction = 'FR' | 'PF';
export type PalMode = 'enseignement' | 'exploration';
export type PalType = 'bapteme' | 'formation' | 'guidee' | 'exploration';
export type Tone = 'ok' | 'info' | 'warn' | 'err' | 'muted';

/** Profil polynésien saisi par le DP (diver.pf). */
export interface PfSaisie {
  aptitudes?: string[];
  gaz?: string[];
  fonctions?: string[];
  diplome_homologue?: string | null;
  stagiaire?: boolean;
  patente?: boolean;
  brevets?: string;
  attestation?: string | null;
}

export interface Diver {
  id: string;
  nom: string;
  prenom: string;
  licence?: string | null;
  niveau_plongeur?: NiveauPlongeur;
  niveau_encadrant?: NiveauEncadrant;
  aptitudes_sup?: string[];
  rifap?: boolean;
  tiv?: boolean;
  /** 'PN' | 'PN-C' */
  nitrox?: string[];
  /** 'PTH-40' | 'PTH-70' | 'PTH-120' */
  trimix?: string[];
  recycleurs?: string[];
  /** AAAA-MM-JJ */
  date_naissance?: string | null;
  /** Code de DIPLOMES_PRO (encadrement.ts). */
  diplome_pro?: string | null;
  /** Niveau saisi, quand diverForCadre l'a remplacé. */
  niveau_encadrant_annuaire?: NiveauEncadrant;
  /** Enseignant sans diplôme pro en SCA : pas DP (diverForCadre). */
  dp_diplome_pro_requis?: boolean;
  medical?: string | null;
  notes?: string | null;
  licence_fin?: string | null;
  representant_legal?: string | null;
  autorisation_parentale_saison?: string | null;
  source?: string | null;
  external_id?: string | null;
  pf?: PfSaisie | null;
  updated_at?: string;
  deleted_at?: string | null;
  /** Supprimé (liste incrémentale) ou suppression en attente d'envoi. */
  deleted?: boolean;
  _pending?: boolean;
}

export type DiversById = Record<string, Diver>;

export interface Coords {
  lat: number;
  lng: number;
}

export interface Site {
  id: string;
  nom: string;
  /** Ex. : 'En mer', 'Lac', 'Piscine'. */
  milieu?: string | null;
  profondeur_max?: number | string | null;
  notes?: string | null;
  depart_bord?: boolean;
  depart_bateau?: boolean;
  shot_line?: boolean;
  region?: string | null;
  acces_secours?: string | null;
  caisson?: string | null;
  ville?: string | null;
  pays?: string | null;
  pays_code?: string | null;
  coordonnees?: Coords | null;
  updated_at?: string;
  deleted_at?: string | null;
  /** Supprimé (liste incrémentale) ou suppression en attente d'envoi. */
  deleted?: boolean;
  _pending?: boolean;
}

export type DocumentType = 'fiche' | 'checklist';

/** PDF archivé par le serveur. */
export interface DiveDocument {
  type: DocumentType;
  bytes?: number;
  sha256?: string;
  created_at?: string | null;
}

export interface PalMembre {
  /** Anciennes archives : licence recopiée dans la palanquée. */
  licence?: string | null;
  id?: string;
  /** Plongeur de l'annuaire (absent pour un baptême saisi). */
  diverId?: string;
  aptitude: Aptitude;
  /** Baptisé saisi à la volée (nom, prénom), hors annuaire. */
  _bapteme?: boolean;
  nom?: string;
  prenom?: string;
  /** Polynésie : encadrement rémunéré. */
  remunere?: boolean;
}

export interface Palanquee {
  id: string;
  nom?: string;
  /** Nom proposé par l'application, tant que le DP ne l'a pas changé. */
  nomAuto?: boolean;
  membres: PalMembre[];
  /** Profondeur max prévue (m). */
  profMax: number;
  /** Durée prévue (min). */
  duree: number;
  /** DTR prévue (min) ; null : à saisir. */
  dtr?: number | null;
  no_deco?: boolean;
  shot_line?: boolean;
  /** 'Air' | 'Nx ≤ 40%' | 'Nx > 40%' | 'Tx' | 'O2' */
  melanges?: string[];
  mode?: PalMode | null;
  /** % d'O₂ du gaz fond (nitrox), puis du gaz de déco. */
  o2?: number | string | null;
  o2_deco?: number | string | null;
  /** % d'hélium du gaz fond (trimix). */
  he?: number | string | null;
  /** Polynésie : 10 m de plus en formation (art. 26). */
  derogation_formation_60?: boolean;
}

/** Réponses du profil de plongée ; les autres clés viennent des questions. */
export interface Answers {
  date?: string;
  site_id?: string;
  site_nom?: string;
  /** Anciennes plongées : nom libre du site. */
  site?: string;
  site_ville?: string | null;
  site_pays?: string | null;
  milieu?: string;
  /** 'Exploration' | 'Enseignement' | 'Mixte' */
  activite?: string;
  dp_id?: string;
  dp_nom?: string;
  dp_qual?: NiveauEncadrant;
  dp_remunere?: boolean;
  prof_max?: string;
  depart_bord?: boolean;
  depart_bateau?: boolean;
  mineurs?: boolean;
  handisub?: boolean;
  etrangers?: boolean;
  air?: boolean;
  nitrox?: boolean;
  trimix?: boolean;
  recycleur?: boolean;
  vhf?: boolean;
  shot_line?: boolean;
  jurisdiction?: string;
  structure?: string;
  structure_type?: string | null;
  sec_surface?: string;
  sec_surface_membres?: string[];
  sec_surface_externes?: string;
  moyen_rappel?: string;
  chef_bord?: boolean;
  distance_cote?: string | number;
  recycleur_modeles?: string;
  bloc_relais_gaz?: string[];
  meteo?: string;
  maree_horaire?: string;
  maree_heure?: string;
  maree_coef?: string;
  fiche_observations?: string;
  urgence_num?: string;
  site_prof_max?: number | string | null;
  site_pays_code?: string | null;
  site_coords?: Coords | null;
  site_acces_secours?: string | null;
  site_caisson?: string | null;
  [question: string]: unknown;
}

/** Palier réalisé : minutes par profondeur ('9', '6', '3'). */
export type Paliers = Record<string, string | number | null | undefined>;

export interface PalierConfort {
  on: boolean;
  profondeur?: string | number;
  duree?: string | number;
}

/** Plongée réalisée d'une palanquée, saisie à la sortie. */
export interface Realise {
  duree?: string | number;
  profMax?: string | number;
  dtr?: string | number;
  commentaire?: string;
  paliers?: Paliers;
  confort?: PalierConfort;
}

/** Plongeur qui n'a pas plongé : resté à bord ou revenu aussitôt. */
export interface Abandon {
  /** Heure notée, « HH:MM ». */
  heure: string;
  motif?: string;
}

/** Par membre, clé « palanquée-plongeur » (cf. ./abandons.ts). */
export type Abandons = Record<string, Abandon>;

/** Suivi temps réel, par palanquée ou par item de check-list. */
export interface RenderState {
  pressions?: Record<string, string>;
  realises?: Record<string, Realise>;
  /** Heure d'entrée HH:MM. */
  heuresDebut?: Record<string, string>;
  /** Instant exact (ms) de mise à l'eau, pour le chronomètre. */
  departs?: Record<string, number>;
  heuresFin?: Record<string, string>;
  abandons?: Abandons;
  checked?: Record<string, boolean>;
  comments?: Record<string, string>;
}

export type DiveStatus = 'prepared' | 'in_progress' | 'archived';

/** Plongée : contenu complet (serveur, store local) ou résumé (listes). */
export interface Dive {
  id: string;
  client_uuid?: string;
  server_id?: string;
  club_id?: string | null;
  status?: DiveStatus;
  answers?: Answers | string;
  palanquees?: Palanquee[] | string;
  render_state?: RenderState | string;
  site_nom?: string | null;
  dp_nom?: string | null;
  dp_qual?: string | null;
  activite?: string | null;
  date_plongee?: string | null;
  planned_at?: string | null;
  started_at?: string | null;
  closed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  deleted_at?: string | null;
  /** Supprimé (liste incrémentale) ou suppression en attente d'envoi. */
  deleted?: boolean;
  nb_palanquees?: number;
  nb_plongeurs?: number;
  documents_status?: 'pending' | 'ok' | 'error' | null;
  documents?: DiveDocument[];
  drive_status?: 'pending' | 'ok' | null;
  drive_link?: string | null;
  drive_synced?: boolean;
  drive_owner?: string | null;
  duplicate?: boolean;
  /** Écarts aux règles relevés par le serveur à l'archivage. */
  ecarts?: string[];
  revision?: number;
  content_revision?: number;
  synced?: boolean;
  _pending?: boolean;
  _stale?: boolean;
}

/** Manquement à une règle, tel que l'affiche l'écran des palanquées. */
export interface Issue {
  tone: Tone;
  code: string;
  text: string;
  ref?: string | null;
  /** Plongeurs concernés (diverId). */
  ids?: string[];
}

export interface MelangeOption {
  value: string;
  allowed: boolean;
  reason: string | null;
}

/** Collecteur d'issues passé aux règles d'un domaine. */
export type AddIssue = (tone: Tone, code: string, text: string, ref?: string | null, ids?: string[]) => void;

/** Membre rattaché à sa fiche d'annuaire (null pour un baptême saisi). */
export interface MembreResolu extends PalMembre {
  diver: Diver | null;
}

/** Condition d'affichage d'une question ou d'un item de check-list. */
export type Condition = ((answers: Answers) => unknown) | Record<string, unknown>;

/** Plafonds et rôles d'une palanquée transmis à rolesFor. */
export interface PalContext {
  maxEnsLevel?: string | null;
  mode?: PalMode | null;
}

/** Item de check-list ; `when` : condition d'affichage. */
export interface ChecklistItem {
  id: string;
  text: string;
  ref?: string;
  tags?: string[];
  when?: Condition;
}

/** Question du profil de plongée. */
export interface Question {
  id: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  hint?: string;
  suffix?: string;
  ref?: string;
  cols?: number;
  when?: Condition;
}

export interface QuestionSection {
  id: string;
  title: string;
  questions: Question[];
}

export interface ChecklistPhase {
  phase: number;
  phaseTitle: string;
  items: ChecklistItem[];
}
