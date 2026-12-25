# DP Assistant

Outil d'aide à la décision pour le **Directeur de Plongée (DP)** — conforme au Code du Sport (Art. A322-71 à A322-101) et aux textes fédéraux FFESSM.

Profilage de la plongée, check-list conditionnelle, composition des palanquées par aptitude, fiche de sécurité Art. A322-72, suivi en temps réel et archivage Drive — sur un seul outil accessible depuis un téléphone sur site.

**URL de production :** https://dp-fede.bullesenvalais.ch

---

## Sommaire

- [Technologies](#technologies)
- [Architecture globale](#architecture-globale)
- [Frontend](#frontend)
- [Backend PHP](#backend-php)
- [Base de données](#base-de-données)
- [Authentification](#authentification)
- [Flux de plongée](#flux-de-plongée)
- [Déploiement](#déploiement)
- **[Règles métier détaillées → RULES.md](RULES.md)**
- **[Tests métier → TESTING.md](TESTING.md)**
- **[Sécurité (vue d'ensemble + audit GCP) → docs/security/](docs/security/README.md)**

---

## Technologies

### Frontend

| Technologie                  | Usage                                                            | Version          |
| ---------------------------- | ---------------------------------------------------------------- | ---------------- |
| **React**                    | UI composants, state management                                  | 18 (npm, bundlé) |
| **esbuild**                  | Bundle JSX + modules ES → `dist/app.js`, CSS → `dist/styles.css` | 0.28             |
| **Google Identity Services** | OAuth 2.0 sign-in + Drive token                                  | GIS SDK          |
| **Google Drive API v3**      | Upload PDF, gestion dossier `dp-fede`                            | REST via `fetch` |
| **Open-Meteo API**           | Pré-remplissage météo (vent, température)                        | REST public      |
| **Google Maps / Places API** | Sélecteur de carte pour les sites                                | JS Maps SDK      |

> Tout le code applicatif est en modules ES sous `src/`, bundlé par esbuild
> (`npm run build`, entrée `src/app/main.tsx`). `index.html` ne charge plus que
> `inline-boot.js`, Google Identity Services, Google Maps et `app.js`.

### Backend

| Technologie     | Usage                           | Version                                           |
| --------------- | ------------------------------- | ------------------------------------------------- |
| **PHP**         | API REST                        | 8.6 en production (FPM, pool dédié) ; 8.5 minimum |
| **MariaDB**     | Persistance                     | 10.x                                              |
| **wkhtmltopdf** | Génération PDF server-side      | installé sur le Pi                                |
| **nginx**       | Reverse proxy + CSP headers     | —                                                 |
| **APCu**        | Rate-limiting login (optionnel) | extension PHP                                     |

### Infrastructure

| Composant          | Détail                                                         |
| ------------------ | -------------------------------------------------------------- |
| **Serveur**        | Raspberry Pi — `pi@bullesenvalais.ch`                          |
| **Frontend root**  | `/var/www/html/dp-fede/`                                       |
| **Backend root**   | `/var/www/dp-fede-api/`                                        |
| **Config secrète** | `/etc/dp-fede/config.php` (hors web root, `640 root:www-data`) |

---

## Architecture globale

```mermaid
graph TD
    Browser["Navigateur\n(React 19, bundle esbuild)"]
    Nginx["nginx\n(TLS, CSP, proxy)"]
    PHP["PHP-FPM\n/var/www/dp-fede-api"]
    MariaDB["MariaDB\ndp_fede"]
    wkhtmltopdf["wkhtmltopdf\n(PDF server-side)"]
    Drive["Google Drive API v3"]
    GIS["Google Identity\nServices (OAuth 2.0)"]
    OpenMeteo["Open-Meteo API\n(météo)"]
    Maps["Google Maps/Places API"]

    Browser -->|HTTPS| Nginx
    Nginx -->|/api/*| PHP
    Nginx -->|fichiers statiques| Browser
    PHP --> MariaDB
    PHP --> wkhtmltopdf
    Browser -->|Drive upload| Drive
    Browser -->|OAuth token| GIS
    Browser -->|fetch météo| OpenMeteo
    Browser -->|carte| Maps
```

### Flux de données par écran

```mermaid
sequenceDiagram
    participant U as Utilisateur
    participant App as src/app (state)
    participant API as Backend PHP
    participant DB as MariaDB
    participant Drive as Google Drive

    U->>App: Connexion Google OAuth
    App->>API: POST /api/auth/google
    API->>DB: INSERT/UPDATE users + sessions
    API-->>App: cookie session HttpOnly

    U->>App: Étape 1 — Profil de plongée
    App->>API: GET /api/sites, GET /api/divers
    API->>DB: SELECT sites, divers WHERE user_id=?
    DB-->>App: liste sites/plongeurs

    U->>App: Étape 4 — Fiche (suivi temps réel)
    App->>API: auto-save PATCH /api/dives/:id (outbox offline-first)

    U->>App: Étape 5 — Archivage
    App->>API: POST /api/pdf/fiche (HTML → wkhtmltopdf)
    API-->>App: blob PDF
    App->>Drive: upload PDF (OAuth Drive token)
    App->>API: POST /api/dives (answers + palanquées + drive_link)
    API->>DB: INSERT dives
```

---

## Frontend

### Structure des fichiers

Organisation par fonctionnalité (`src/`), un template HTML source et les
fichiers statiques dans `public/`. `dist/` (gitignoré) est produit par
`npm run build`.

```
/
├── index.html                 ← Template HTML source (copié tel quel dans dist/)
├── build.js                   ← esbuild : src/app/main.tsx → dist/app.js, styles, public/ → dist/
├── public/                    ← Copié tel quel dans dist/
│   ├── sw.js                  ← Service Worker (VERSION = hash du build)
│   ├── inline-boot.js         ← Amorçage hors bundle (fallback, GOOGLE_CLIENT_ID, Maps, SW)
│   ├── site.webmanifest, favicon*, apple-touch-icon.png, android-chrome-*.png
│   └── logo-ffessm.png
│
├── src/
│   ├── app/                   ← Shell applicatif
│   │   ├── main.tsx           ← Entrée du bundle : bootstrap() puis rendu React
│   │   ├── bootstrap.ts       ← net monitor → décoration offline d'api → sync.start()
│   │   ├── App.tsx            ← Composition (providers, hooks, layout)
│   │   ├── constants.ts       ← STEPS, écrans admin, étapes prepare/execute
│   │   ├── derive.ts          ← Notes profil, palanquées bloquantes, progression
│   │   ├── dive-content.ts    ← Parsing du contenu d'une plongée, dates
│   │   ├── hooks/             ← useDiveSession, useDiveActions, useDiveLifecycle,
│   │   │                        useStepNavigation, useDirectory, useOutboxItems, useAuthExpired
│   │   └── components/        ← Topbar, DiveStepper, AdminNav, SideSummary, FootNav,
│   │                            UrgenceModal, ExecuteOverlays, ConfirmModals, ScreenRouter
│   ├── screens/               ← Un fichier par écran (screen-*.tsx)
│   │   ├── screen-home.tsx        ← Accueil — plongées préparées / en cours / archives
│   │   ├── screen-login.tsx       ← Mire de connexion Google
│   │   ├── screen-splash.tsx      ← Splash de bienvenue (une fois par session)
│   │   ├── screen-profil.tsx      ← Étape 1 — Questionnaire profil de plongée
│   │   ├── screen-palanquees.tsx  ← Étape 2 — Composition palanquées par aptitude
│   │   ├── screen-checklist.tsx   ← Étape 3 — Check-list conditionnelle 2 phases
│   │   ├── screen-fiche.tsx       ← Étape 4 — Fiche Art. A322-72 + suivi temps réel
│   │   ├── screen-archive.tsx     ← Étape 5 — PDF serveur + archivage Google Drive
│   │   ├── screen-archives.tsx    ← Historique
│   │   ├── screen-account.tsx     ← Mon compte
│   │   └── screen-admin-{divers,sites,users}.tsx ← Administration
│   ├── components/            ← UI partagée : ui.tsx, cds-link.tsx, format.ts,
│   │                            sync-drawer.tsx, toast.tsx, error-boundary.tsx,
│   │                            diver-form.tsx, components.tsx (ré-exports)
│   ├── auth/                  ← auth-context.tsx (Google OAuth, session, offline), super-admin.ts
│   ├── domain/                ← Règles métier pures (sans React ni DOM, testées par node --test)
│   │   ├── index.ts           ← Point d'entrée (ré-exporte tout)
│   │   ├── cds-tables.ts      ← Tableaux des annexes III-15 a à III-18 c
│   │   ├── pal-rules.ts       ← validatePal (règles par annexe)
│   │   ├── pal-helpers.ts     ← rangs, qualifications, contexte de palanquée, derivePalMode
│   │   ├── depth-clamp.ts     ← computePalHardLimit, clampProfMax
│   │   ├── aptitudes.ts       ← APTITUDE_MAP, getDiverAptitudes, getDpMaxDepth, getPalType…
│   │   ├── questions.ts, checklist.ts, conditions.ts, milieu.ts
│   │   ├── levels.ts, cds-articles.ts, reglementation.ts, fiche.ts, emergency.ts
│   │   └── types.ts           ← Types du domaine
│   ├── offline/               ← net.ts, uuid.ts, offline-store.ts, outbox.ts, sync.ts,
│   │                            offline-api.ts, use-online.tsx, use-auto-save.tsx
│   ├── api/                   ← api.ts (fetch + CSRF), google-drive.ts, drive-upload.ts, storage-keys.ts
│   └── styles/styles.css      ← Design system (custom properties, layout)
│
├── tests/                     ← Tests unitaires (node --test, modules ES — voir TESTING.md)
│   ├── setup.js               ← Regroupe les exports de src/domain/
│   ├── helpers/               ← builders.js, offline-harness.js (fabriques offline neuves par test)
│   ├── fixtures/pal-rules.json← Cas réglementaires partagés avec PHPUnit
│   └── *.test.js
└── tests-e2e/                 ← Playwright (prod) + local-smoke.spec.js (dist/ local, API simulée)
```

### State management (`src/app/`)

Tout l'état de la plongée ouverte vit dans `useDiveSession` (`src/app/hooks/use-dive-session.ts`), composé par `App.tsx`. Il est sauvegardé automatiquement (debounce 500 ms, `useAutoSave`) via `api.dives.update` → outbox → `PATCH /api/dives/:id`.

```mermaid
graph LR
    subgraph "État global — useDiveSession"
        answers["answers\n{site_id, date, dp_id,\n milieu, activite, …}"]
        palanquees["palanquees\n[{id, membres, profMax, duree,\n  melange, …}]"]
        checked["checked\n{p1_meteo: true, …}"]
        comments["comments\n{p1_meteo: 'note…', …}"]
        pressions["pressions\n{'palId-diverId': '50'}"]
        realises["realises\n{'palId': {profMax, duree, dtr}}"]
        heuresDebut["heuresDebut\n{'palId': 'HH:MM'}"]
        heuresFin["heuresFin\n{'palId': 'HH:MM'}"]
        plongeeFigee["plongeeFigee\n(bool — gel définitif)"]
        archiveDone["archiveDone\n(bool — upload terminé)"]
    end
```

**Règles de verrouillage de navigation :**

| Condition                                         | Étapes verrouillées |
| ------------------------------------------------- | ------------------- |
| Une palanquée a commencé (`heuresDebut` non vide) | Étapes 1, 2, 3      |
| Plongée figée (`plongeeFigee = true`)             | Étapes 1, 2, 3, 4   |

### Référentiels métier (`src/domain/`)

Modules ES purs, importés par les écrans (`import { … } from '../domain/index.ts'`)
et par les tests Node.

| Export                                                | Module            | Contenu                                                     |
| ----------------------------------------------------- | ----------------- | ----------------------------------------------------------- |
| `LEVELS`, `STRUCTURE_LABELS`                          | `levels.ts`       | Libellés des niveaux (flag `canBeDP`) et types de structure |
| `APTITUDE_MAP`                                        | `aptitudes.ts`    | Mapping niveau → aptitudes `{mandatory[], optional[]}`      |
| `getDiverAptitudes(diver, isExploration, palContext)` | `aptitudes.ts`    | Aptitudes selon niveau + contexte                           |
| `getDpMaxDepth(palType, dp)`                          | `aptitudes.ts`    | Prof. max dirigée par le DP selon le type de palanquée      |
| `getPalType(membres, mode)`                           | `aptitudes.ts`    | `'bapteme'                                                  | 'formation' | 'guidee'  | 'exploration'` |
| `getAvailableMelanges(dp)`                            | `aptitudes.ts`    | Mélanges autorisés selon les qualifications du DP           |
| `QUESTIONS`                                           | `questions.ts`    | Sections du questionnaire, questions conditionnelles        |
| `CHECKLIST_RULES`                                     | `checklist.ts`    | 2 phases, items conditionnels (voir ci-dessous)             |
| `matchCondition(when, answers)`                       | `conditions.ts`   | Évalue une condition `when`                                 |
| `getMilieuType(milieu)`, `isMilieuNaturel(milieu)`    | `milieu.ts`       | Normalise → `'mer'                                          | 'lac'       | 'piscine' | 'fosse'`       |
| `sortMembresForFiche(membres)`                        | `fiche.ts`        | Tri encadrant → PE/PA → baptême, serre-file en fin          |
| `CDS_ARTICLES`, `parseCdsRefs(text)`                  | `cds-articles.ts` | Articles du Code du sport cités                             |
| `getEmergencyInfo(paysCode, milieu)`                  | `emergency.ts`    | Numéros d'urgence                                           |
| `validatePal`, `derivePalMode`, `isBassinDerogation`… | `pal-rules.ts`    | Validation d'une palanquée                                  |
| `computePalHardLimit`, `clampProfMax`                 | `depth-clamp.ts`  | Plafond de profondeur d'une palanquée                       |

#### Check-list conditionnelle

La check-list est générée dynamiquement selon `answers`. Chaque item a un champ `when` qui peut être :

- `undefined` → toujours affiché
- `{key: true}` → affiché si `answers[key]` est truthy
- `function(answers) => bool` → condition personnalisée

```mermaid
graph TD
    A[answers du profil] --> B{matchCondition when}
    B -->|true| C[Item visible]
    B -->|false| D[Item masqué]
    C --> E[Cochable + commentaire]
```

**Phase 1 — Préparation (avant arrivée sur site) :** météo, blocs, nitrox/trimix, recycleurs, O₂, trousse, documents, VHF, carburant, shot-line, secours, fiche pré-remplie.

**Phase 2 — Sur site (avant mise à l'eau) :** appel nominatif, briefing, rappels de sécurité (moyen de rappel), composition palanquées, sécurité surface, fiche, pavillon Alpha, échelle, shot-line, nitrox signature, planifs déco, bord d'entrée, décision finale DP.

### Persistance cross-plongée

| Clé localStorage  | Contenu                                           | Survit à `startNew()` |
| ----------------- | ------------------------------------------------- | --------------------- |
| `dp-assistant-v1` | Brouillon complet (answers, palanquées, checked…) | Non (effacée)         |
| `dp-rappel-moyen` | Dernier moyen de rappel saisi                     | **Oui**               |

---

## Backend PHP

### Routing (`backend/index.php`)

Tous les fichiers de routes sont inclus séquentiellement. Chaque route utilise `Json::abort()` pour les erreurs et `Json::ok()` pour les succès. Le format de réponse est uniforme :

```json
{ "ok": true, "data": { ... } }
{ "ok": false, "error": "Message d'erreur" }
```

### Routes API

#### `POST /api/auth/google`

Échange un credential Google ID token contre une session PHP.

- Vérifie la signature JWT via `https://oauth2.googleapis.com/tokeninfo`
- Crée ou met à jour l'utilisateur (`users`)
- Premier utilisateur = admin automatique
- Génère un cookie `dp_session` (HttpOnly, SameSite=Lax, Secure) + cookie CSRF `dp_csrf`
- Rate-limited : 10 tentatives / 15 min / IP (APCu)

#### `GET /api/auth/me`

Retourne l'utilisateur connecté (depuis le cookie de session).

#### `POST /api/auth/logout`

Supprime la session en base et expire les cookies.

#### `PATCH /api/auth/account`

Met à jour le profil de l'utilisateur connecté (club, président, urgence).

#### `GET /api/divers`

Liste les plongeurs de l'utilisateur connecté, avec leurs qualifications construites.

#### `POST /api/divers`

Crée un nouveau plongeur. Valide nom, niveau, qualifications.

#### `PUT /api/divers/:id`

Met à jour un plongeur (appartenance vérifiée).

#### `DELETE /api/divers/:id`

Supprime un plongeur (appartenance vérifiée).

#### `GET /api/sites`

Liste les sites de plongée de l'utilisateur connecté.

#### `POST /api/sites`

Crée un site avec coordonnées GPS (JSON), milieu, profondeur max, options départ.

#### `PUT /api/sites/:id` / `DELETE /api/sites/:id`

Mise à jour / suppression (appartenance vérifiée).

#### `GET /api/dives`

Liste les plongées de l'utilisateur (ordre décroissant). Paramètre optionnel `?since=ISO8601` pour le pull incrémental offline.

#### `GET /api/dives/:id`

Retourne une plongée complète (answers + palanquées + render_state JSON parsés).

#### `POST /api/dives`

Crée une plongée (cycle de vie `status` : `prepared` → `in_progress` → `archived`). Idempotent via `client_uuid`.

#### `PATCH /api/dives/:id` / `DELETE /api/dives/:id`

Met à jour (answers, palanquées, render_state, status, drive_link) ou soft-delete une plongée.

#### `POST /api/pdf/fiche`

Reçoit un `html` (rendu React off-screen) + `filename`. Lance `wkhtmltopdf` en subprocess. Retourne le blob PDF.

#### `GET /api/users` (admin)

Liste tous les utilisateurs.

#### `GET /api/users/stats` (admin)

Statistiques agrégées (nombre plongeurs, sites, archives par utilisateur).

#### `PATCH /api/users/:id/role` (admin)

Change le rôle d'un utilisateur (`admin` | `user`).

#### `DELETE /api/users/:id` (admin)

Supprime un utilisateur et toutes ses données (CASCADE).

### Bibliothèques PHP (`backend/lib/`)

| Fichier        | Rôle                                                                                |
| -------------- | ----------------------------------------------------------------------------------- |
| `Config.php`   | Lecture de `/etc/dp-fede/config.php` — DB credentials, domain, Google client secret |
| `Db.php`       | Singleton PDO MariaDB — connexion + migration automatique au démarrage              |
| `Auth.php`     | Vérification session, `requireAuth()`, `requireAdmin()`                             |
| `Csrf.php`     | Double-submit cookie — génération + validation du header `X-CSRF-Token`             |
| `Json.php`     | `Json::ok($data)`, `Json::abort($code, $msg)`                                       |
| `Validate.php` | Validation de champs (longueur, format, enum…)                                      |
| `Smtp.php`     | (Réservé — notifications email non activées)                                        |

---

## Base de données

### Schéma complet

```mermaid
erDiagram
    users {
        INT id PK
        VARCHAR google_sub UK
        VARCHAR email UK
        VARCHAR nom
        VARCHAR prenom
        VARCHAR avatar_url
        ENUM role "admin|user"
        VARCHAR club_nom
        VARCHAR club_numero
        VARCHAR club_siret
        VARCHAR structure_type
        VARCHAR president_prenom
        VARCHAR president_nom
        VARCHAR president_tel
        VARCHAR urgence_defaut
        DATETIME created_at
        DATETIME last_login
    }

    sessions {
        CHAR id PK "64 hex — random_bytes(32)"
        INT user_id FK
        VARCHAR ip_addr
        VARCHAR user_agent
        DATETIME expires_at
        DATETIME created_at
    }

    divers {
        CHAR id PK "UUID v4"
        INT user_id FK
        VARCHAR nom
        VARCHAR prenom
        VARCHAR licence
        VARCHAR niveau "déprécié"
        VARCHAR niveau_plongeur "N1|N2|N3"
        VARCHAR niveau_encadrant "N4|N5|E1|E2|E3|E4|GP"
        JSON qualifs "[PN, RIFAP, …]"
        JSON aptitudes_sup
        DATE medical
        TEXT notes
        DATETIME created_at
        DATETIME updated_at
    }

    sites {
        CHAR id PK "UUID v4"
        INT user_id FK
        VARCHAR nom
        ENUM milieu "En mer|Lac|Carrière|Piscine|Autre"
        DECIMAL profondeur_max
        JSON coordonnees "{lat, lng}"
        TEXT notes
        TINYINT depart_bord
        TINYINT depart_bateau
        TINYINT shot_line
        VARCHAR ville
        VARCHAR pays
        VARCHAR pays_code "ISO 3166-1 alpha-3"
        VARCHAR region
        DATETIME created_at
    }

    dives {
        VARCHAR id PK "UUID v4"
        INT user_id FK
        VARCHAR client_uuid "UUID v4 client (idempotence)"
        VARCHAR site_nom
        DATETIME date_plongee
        VARCHAR dp_nom
        VARCHAR dp_qual
        VARCHAR activite
        ENUM status "prepared|in_progress|archived"
        DATETIME planned_at
        DATETIME started_at
        DATETIME closed_at
        MEDIUMTEXT answers "JSON sérialisé"
        MEDIUMTEXT palanquees "JSON sérialisé"
        MEDIUMTEXT render_state "JSON sérialisé"
        VARCHAR drive_link
        DATETIME deleted_at "soft-delete"
        TIMESTAMP updated_at
        TIMESTAMP created_at
    }

    users ||--o{ sessions : "a"
    users ||--o{ divers : "possède"
    users ||--o{ sites : "possède"
    users ||--o{ dives : "possède"
```

### Table `users`

| Colonne                    | Type                | Description                                     |
| -------------------------- | ------------------- | ----------------------------------------------- |
| `id`                       | INT PK AUTO         | Identifiant interne                             |
| `google_sub`               | VARCHAR(255) UNIQUE | Subject Google OAuth — identifiant stable       |
| `email`                    | VARCHAR(255) UNIQUE | Email Google                                    |
| `nom` / `prenom`           | VARCHAR(100)        | Nom affiché                                     |
| `avatar_url`               | VARCHAR(500)        | URL avatar Google                               |
| `role`                     | ENUM                | `'admin'` ou `'user'` — premier inscrit = admin |
| `club_nom`                 | VARCHAR(200)        | Nom du club / structure                         |
| `club_numero`              | VARCHAR(50)         | Numéro de club FFESSM                           |
| `club_siret`               | VARCHAR(50)         | SIRET ou N° d'entreprise                        |
| `structure_type`           | VARCHAR(20)         | `club` / `sca` / `csa` / `autre`                |
| `president_prenom/nom/tel` | VARCHAR             | Coordonnées président (pour fiche de sécurité)  |
| `urgence_defaut`           | VARCHAR(20)         | Numéro d'urgence local (ex. `144`, `15`)        |
| `created_at`               | DATETIME            | Première connexion                              |
| `last_login`               | DATETIME            | Dernière connexion                              |

### Table `sessions`

| Colonne      | Type         | Description                                          |
| ------------ | ------------ | ---------------------------------------------------- |
| `id`         | CHAR(64) PK  | 32 octets aléatoires encodés en hex (`random_bytes`) |
| `user_id`    | INT FK       | Référence `users.id` (CASCADE DELETE)                |
| `ip_addr`    | VARCHAR(45)  | IP client (IPv4 ou IPv6)                             |
| `user_agent` | VARCHAR(500) | User-Agent navigateur                                |
| `expires_at` | DATETIME     | TTL session (7 jours par défaut)                     |

### Table `divers`

| Colonne            | Type         | Description                                              |
| ------------------ | ------------ | -------------------------------------------------------- |
| `id`               | CHAR(36) PK  | UUID v4 généré côté PHP                                  |
| `user_id`          | INT FK       | Propriétaire (CASCADE DELETE)                            |
| `nom`              | VARCHAR(100) | Nom de famille                                           |
| `prenom`           | VARCHAR(100) | Prénom                                                   |
| `licence`          | VARCHAR(50)  | Numéro de licence FFESSM                                 |
| `niveau_plongeur`  | VARCHAR(3)   | Niveau plongeur : `N1`, `N2`, `N3`                       |
| `niveau_encadrant` | VARCHAR(4)   | Niveau encadrant : `E1`→`E4`, `N4`, `N5`, `GP`           |
| `qualifs`          | JSON         | Tableau de qualifications : `["PN","RIFAP","PADI-OW",…]` |
| `aptitudes_sup`    | JSON         | Aptitudes supplémentaires (recycleur, trimix…)           |
| `medical`          | DATE         | Date d'émission du certificat médical (validité 1 an)    |
| `notes`            | TEXT         | Notes libres du DP                                       |

**Niveaux encadrants reconnus :** `N4` (PA40 guide), `N5` (exploration seule), `E1`→`E4` (moniteurs fédéraux), `GP` (Guide de Palanquée).

**Qualifications reconnues :** `PN` (Plongeur Nitrox), `PN-C` (Nitrox Confirmé), `RIFAP`, `REAN`, `PE-60`, `PADI-OW/AOW/Rescue/DM`, `CMAS-1/2/3`, `BPJEPS` (E2), `BEES1`, `BEES2`, `DEJEPS` (E3), `DEJEPS-E4` (avec CC ou avant réforme), `DESJEPS`, `MF1`, `MF2`, `Trimix`, `Recycleur`.

### Table `sites`

| Colonne          | Type         | Description                                         |
| ---------------- | ------------ | --------------------------------------------------- |
| `id`             | CHAR(36) PK  | UUID v4                                             |
| `user_id`        | INT FK       | Propriétaire                                        |
| `nom`            | VARCHAR(200) | Nom du site                                         |
| `milieu`         | ENUM         | `En mer`, `Lac`, `Carrière`, `Piscine`, `Autre`     |
| `profondeur_max` | DECIMAL(5,1) | Profondeur maximale du site (mètres)                |
| `coordonnees`    | JSON         | `{"lat": 46.1, "lng": 7.0}` — sélecteur Google Maps |
| `notes`          | TEXT         | Notes libres                                        |
| `depart_bord`    | TINYINT(1)   | Départ du bord possible                             |
| `depart_bateau`  | TINYINT(1)   | Départ en bateau possible                           |
| `shot_line`      | TINYINT(1)   | Shot-line présente sur le site                      |
| `ville`          | VARCHAR(150) | Ville / localité                                    |
| `pays`           | VARCHAR(80)  | Pays (nom complet)                                  |
| `pays_code`      | VARCHAR(3)   | Code ISO 3166-1 alpha-3                             |
| `region`         | VARCHAR(150) | Région / canton                                     |

### Table `dives`

Cycle de vie d'une plongée : `prepared` → `in_progress` → `archived`. Soft-delete via `deleted_at`. Idempotence offline via `client_uuid`.

| Colonne                                   | Type           | Description                                                       |
| ----------------------------------------- | -------------- | ----------------------------------------------------------------- |
| `id`                                      | VARCHAR(36) PK | UUID v4                                                           |
| `user_id`                                 | INT FK         | Propriétaire (sans CASCADE — données conservées)                  |
| `client_uuid`                             | VARCHAR(36)    | UUID v4 côté client — idempotence du rejeu outbox                 |
| `site_nom`                                | VARCHAR(255)   | Nom du site (dénormalisé pour affichage)                          |
| `date_plongee`                            | DATETIME       | Date / heure de la plongée                                        |
| `dp_nom`                                  | VARCHAR(200)   | Nom du DP (dénormalisé)                                           |
| `dp_qual`                                 | VARCHAR(20)    | Qualification DP (ex. `E3`)                                       |
| `activite`                                | VARCHAR(50)    | `Exploration`, `Enseignement`, `Mixte`                            |
| `status`                                  | ENUM           | `prepared` / `in_progress` / `archived`                           |
| `planned_at` / `started_at` / `closed_at` | DATETIME       | Jalons du cycle de vie                                            |
| `answers`                                 | MEDIUMTEXT     | JSON sérialisé du formulaire complet (profil, palanquées…)        |
| `palanquees`                              | MEDIUMTEXT     | JSON sérialisé des palanquées enrichies (noms plongeurs)          |
| `render_state`                            | MEDIUMTEXT     | JSON sérialisé du suivi temps réel (pressions, réalisés, heures…) |
| `drive_link`                              | VARCHAR(500)   | URL Google Drive du PDF fiche de sécurité                         |
| `deleted_at`                              | DATETIME       | Soft-delete (NULL = actif)                                        |

#### Contenu JSON `answers` (principaux champs)

```json
{
  "site_id": "uuid",
  "site_nom": "Grotte du Nant",
  "date": "2026-05-28T09:00",
  "dp_id": "uuid",
  "dp_nom": "Dupont Jean",
  "dp_qual": "E3",
  "milieu": "Lac",
  "activite": "Exploration",
  "prof_max": "40 m",
  "depart_bord": true,
  "depart_bateau": false,
  "air": true,
  "nitrox": false,
  "trimix": false,
  "recycleur": false,
  "mineurs": false,
  "handisub": false,
  "etrangers": false,
  "sec_surface": true,
  "sec_surface_membres": ["uuid1"],
  "vhf": false,
  "o2": true,
  "trousse": true,
  "plan_secours": true,
  "eau_potable": true,
  "bouee_surface": true,
  "moyen_rappel": "sondeur",
  "urgence_num": "144",
  "meteo": "Vent NE 10 km/h, bonne visibilité",
  "fiche_observations": "RAS",
  "heuresDebut": { "palId": "09:15" },
  "heuresFin": { "palId": "10:05" }
}
```

#### Contenu JSON `palanquees` (exemple)

```json
[
  {
    "id": "uuid-pal",
    "profMax": 35,
    "duree": 40,
    "dtr": 4,
    "melanges": ["Air"],
    "no_deco": true,
    "shot_line": false,
    "membres": [
      {
        "diverId": "uuid-diver",
        "aptitude": "E2",
        "nom": "MARTIN",
        "prenom": "Sophie",
        "licence": "12345678"
      }
    ]
  }
]
```

---

## Authentification

```mermaid
sequenceDiagram
    participant B as Navigateur
    participant GIS as Google Identity Services
    participant API as /api/auth/google
    participant DB as MariaDB

    B->>GIS: Bouton "Se connecter avec Google"
    GIS-->>B: credential (JWT signé par Google)
    B->>API: POST {credential}
    API->>GIS: GET /tokeninfo?id_token=...
    GIS-->>API: {sub, email, name, picture}
    API->>DB: INSERT/UPDATE users ON DUPLICATE KEY
    API->>DB: INSERT sessions (id=hex(random_bytes(32)))
    API-->>B: Set-Cookie: dp_session=... (HttpOnly, SameSite=Lax, Secure)
    API-->>B: Set-Cookie: dp_csrf=... (JS-readable)
    B->>B: Stocke état auth dans React context
```

**Protection CSRF :** double-submit cookie. Le cookie `dp_csrf` est lisible par JS ; toutes les requêtes `POST/PUT/PATCH/DELETE` doivent envoyer sa valeur dans le header `X-CSRF-Token`. Le backend vérifie la concordance.

---

## Flux de plongée

```mermaid
stateDiagram-v2
    [*] --> Accueil
    Accueil --> Profil : Nouvelle plongée
    Accueil --> Profil : Reprendre brouillon (aucune plongée en cours)
    Accueil --> Fiche : Reprendre brouillon (plongée en cours)
    Accueil --> Archive : Reprendre brouillon (plongée figée)
    Accueil --> Profil : Cloner une archive

    Profil --> Palanquees : Suivant
    Palanquees --> Checklist : Suivant
    Checklist --> Fiche : Suivant

    Fiche --> Fiche : Début palanquée → VERROUILLAGE étapes 1-3
    Fiche --> Fiche : Fin palanquée → saisie pressions de sortie
    Fiche --> Archive : Confirmation DP → FIGÉE définitivement

    Archive --> Archive : Génération PDF fiche + check-list
    Archive --> Archive : Upload Google Drive
    Archive --> Accueil : Terminé (archiveDone)
```

### États de verrouillage

| État                 | Déclencheur                               | Effet                                                                   |
| -------------------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| **Plongée en cours** | Première palanquée avec `▶ Début`         | Étapes 1, 2, 3 verrouillées (🔒). Auto-sauvé dans localStorage.         |
| **Plongée figée**    | Confirmation DP dans la popup d'archivage | Étapes 1→4 verrouillées définitivement. `plongeeFigee = true` persisté. |
| **Archive terminée** | `doArchive()` réussi                      | Bouton "Terminé" activé → retour accueil + `startNew()`                 |

---

## Déploiement

### Frontend

Seul `dist/` est déployé. Le build (`node build.js`) bundle `src/` dans
`dist/app.js`, copie `index.html` et `public/`, puis remplace
`__SW_VERSION__` dans `dist/sw.js` par un hash du contenu publié.

```bash
npm run build                               # dist/ (sans sourcemap)
bash deploy/deploy-frontend.sh --dry-run    # contrôle (build + rsync -n)
bash deploy/deploy-frontend.sh              # build + rsync dist/ → /var/www/html/dp-fede/
```

Vérification locale du build avant déploiement : `npm run test:e2e:local`
(sert `dist/` sur http://127.0.0.1:8765 et simule l'API).

### Backend PHP

```bash
bash deploy/deploy-backend.sh --dry-run
bash deploy/deploy-backend.sh
```

Détails (PHP 8.6, migrations, sauvegardes, restauration) : `docs/deploy/README.md`.

> Ne jamais déployer `backend/config.php` (gitignored). La config live sur le Pi dans `/etc/dp-fede/config.php`.

### Nginx — après modification

```bash
ssh pi@bullesenvalais.ch "sudo nginx -t && sudo systemctl reload nginx"
```

### CSP — origines whitelistées dans `connect-src`

Toute nouvelle API externe appelée via `fetch()` doit être ajoutée à `connect-src` dans `deploy/nginx-dp-fede-security-headers.conf`, puis réinstallée sur le Pi (`/etc/nginx/snippets/dp-fede-security-headers.conf`).

| Origine                         | Usage                        |
| ------------------------------- | ---------------------------- |
| `'self'`                        | API backend                  |
| `https://maps.googleapis.com`   | Google Maps + Places         |
| `https://maps.gstatic.com`      | Assets Maps                  |
| `https://api.open-meteo.com`    | Météo (bouton précomplétion) |
| `https://www.googleapis.com`    | Google Drive API v3          |
| `https://oauth2.googleapis.com` | Token endpoint OAuth Drive   |
| `https://accounts.google.com`   | Google Identity Services     |

### Google OAuth

- **Client ID :** `813155202106-jlddu3nmfuq552p9673odcegrf5kuke7.apps.googleusercontent.com`
- **GCP Project :** `api-project-813155202106`
- **Scopes demandés :** `openid email profile` (login) + `https://www.googleapis.com/auth/drive.file` (upload PDF)

---

## Avertissement légal

Outil d'aide à la décision. Ne se substitue pas à la responsabilité personnelle du Directeur de Plongée, ni à la lecture du Code du Sport (Art. A322-71 à A322-101) et des textes fédéraux FFESSM en vigueur.
