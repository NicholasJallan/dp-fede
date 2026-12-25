# Changelog

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).
Dates en ISO 8601.

## [Unreleased]

### « N'a pas plongé » (25/12/2026)

- Après la première mise à l'eau, un plongeur ou une palanquée entière qui renonce, resté à bord ou revenu aussitôt, se note depuis sa carte, avec un motif facultatif ; annulable jusqu'à l'archivage. Une palanquée qui renonce ne bloque plus l'archivage.
- Le reste de la palanquée est contrôlé aussitôt : sans son guide ou son binôme, elle est signalée non conforme.
- Le plongeur reste sur la fiche de sécurité (écran, PDF français et polynésien) avec l'heure et le motif, mais ne compte ni dans les écarts relevés à l'archivage, ni dans les statistiques, ni dans le quota polynésien du jour.

### Import de l'annuaire VPDive (25/12/2026)

- Export « Profil des membres » reconnu : titre avant l'en-tête, section des invités écartée, colonne CACI lue comme une fin de validité et convertie en date de certificat. Format à confirmer sur un export réel : `docs/import-plongeurs.md`.
- Classeur Excel refusé avec la marche à suivre.

### Modernisation à fonctions égales (25/12/2026)

- Interface en TypeScript strict ; écrans et moteur de règles découpés en modules de moins de 300 lignes.
- API : table unique des routes (`backend/routes.php`), droit et protection CSRF déclarés pour chacune et testés ; contrôleurs typés, règles du Code du sport dans `backend/lib/Cds`.
- `deploy/recette-http.php` : toute l'API appelée avec sessions sur une base jetable, PDF compris, pour comparer deux versions.

### Tablette de bord (25/12/2026)

- Suivi des palanquées en cartes compactes côte à côte : six palanquées visibles sans défilement sur 10 pouces, en portrait (2 colonnes) et en paysage (3), cibles d'au moins 48 px. Le téléphone garde sa présentation.
- Écran maintenu allumé tant qu'une palanquée est attendue.
- Palanquées sur deux colonnes en préparation, tablette couchée.
- Une saisie ne redessine que la carte concernée ; écrans d'administration chargés à part puis préchargés. Hors ligne, l'installation d'une version est désormais complète ou refusée.

### Fin du stage BEPPA d'Hendaye (25/12/2026)

- Club « BEPPA Hendaye 2026 » fermé : accès retirés, ses fiches archivées restent conservées un an (A322-72). Le diplôme BEPPA reste dans les règles.
- Anciennes structures partagées retirées (code, tables, compte technique) : migration `017_drop_workspaces.sql`.
- `backend/bin/close-club.php` : bilan, export complet (JSON et PDF vérifiés) puis fermeture d'un club par l'exploitant.

### Archivage Google Drive par le serveur (25/12/2026)

- Un responsable relie une fois le Google Drive du club (écran Club) ; le serveur y dépose ensuite la fiche et la check-list de chaque plongée archivée, vérifie leur empreinte et réessaie jusqu'au succès. Plus de dépendance au navigateur, au jeton d'une heure ni à l'appareil du DP.
- Avancement affiché : préparée → en plongée → archivée → déposée sur Drive ; accès retiré par Google signalé au responsable dès l'accueil.
- Jetons chiffrés, révoqués quand la personne quitte le club. Mise en service : `docs/deploy/drive.md`. Migration `016_club_drive.sql`.

### Une fiche de sécurité commencée ne se perd plus (25/12/2026)

- Dès la première mise à l'eau, la fiche ne peut plus être supprimée (application, serveur, contrainte de la base) ; un club ou un compte ayant une plongée en cours ne peut pas être supprimé. Supprimée ailleurs avant le départ, elle est rétablie.
- Enregistrement immédiat à chaque ENTRÉE / SORTIE et quand l'application passe en arrière-plan ; échec d'enregistrement signalé et réessayé ; stockage local renforcé (reconnexion IndexedDB, débordement vers localStorage relu).
- Déconnexion ou changement de club hors ligne : la fiche commencée reste protégée sur l'appareil et repart au retour du même compte.
- Deux appareils sur la même plongée : plus d'écrasement silencieux ; choix « Garder ma version » / « Prendre l'autre version », version refusée conservée (`dive_events`).
- Archivage d'une plongée effectuée mais non conforme : acceptée, avec les écarts inscrits sur la fiche (elle restait bloquée sans archive).
- Accueil : les fiches parties non archivées sont signalées en tête.
- Sauvegarde de la base toutes les heures et copie chiffrée hors du Pi (`deploy/backup-upload-pcloud.sh`).
- Migration `015_dive_safety.sql`.

### Production en PHP 8.6 (04/12/2026)

- Le Pi passe de PHP 8.5 à **PHP 8.6** (pool `dp-fede` sur `php8.6-fpm`, socket `/run/php/php8.6-fpm-dp-fede.sock`,
  crons en `/usr/bin/php8.6`) : `deploy/` (pool, nginx, cron, `deploy-backend.sh` → `php8.6` / `php8.6-fpm`), docs et
  CI (PHPUnit sous 8.6). `composer.json` inchangé (`php >= 8.5`, plateforme 8.5.11) : 839 tests verts sous PHP 8.6,
  dépréciations comprises.

### Revue de code du 25/10/2026 — numéro d'urgence

- Numéro d'urgence (bouton URGENCE, fiche, PDF) : il suit le pays du site, y compris après un changement de site (18 en France, 144 en Suisse, sinon numéro du club ou 112) ; il était figé à l'ouverture d'une nouvelle plongée, avant le choix du site (« 18 » sur un lac suisse). Modifiable dans la section Sécurité surface (`urgence_num`, `urgence_manuel`), retour au numéro du pays en un clic.
- PDF de la fiche : numéros secondaires et canal VHF selon le pays et le milieu (`backend/lib/Emergency.php`, portage de `src/domain/emergency.ts`, cas communs `tests/fixtures/emergency.json`) ; il affichait toujours le CROSS, même en lac.
- Club sans numéro réglé : repli `112` (était `18`), y compris dans les PDF archivés (`DivePdf::clubProfile`, trouvé par la recette sur le Pi).
- Check-list : encadrant sur recycleur en milieu naturel → système de secours indépendant du recycleur (A322-94), JS et PDF.
- DP introuvable dans l'annuaire (pas encore chargé, supprimé) : l'ouverture du profil n'efface plus son nom ni sa qualification, et l'écran Palanquées ne ramène plus les nitrox / trimix à l'air (`src/app/dp-guards.ts`).
- Archivage d'une plongée (A322-72) : les règles bloquantes sont vérifiées sur l'état complet (corps + stocké) à chaque passage en `archived`, même si le PATCH ne porte que le statut ; la mise à l'eau (`in_progress`) n'est jamais refusée. PATCH et POST en transaction (`backend/lib/DiveService.php`), ligne verrouillée (`SELECT … FOR UPDATE`), `UPDATE` limité au club, `documents_status = 'pending'` posé avec le statut ; suppression limitée au club et refusée sur une plongée archivée dans la même instruction.
- Sécurité applicative : `POST /api/auth/google` exige l'origine de l'application (login CSRF, 403 `ORIGIN_FORBIDDEN`) ; niveaux plongeur / encadrant validés (`DiverValidation`, 422 au lieu d'une erreur SQL 500) ; champ reçu en tableau → 422 au lieu d'une `TypeError` 500 (`Validate`) ; proxy SHOM : délais 3 s / 5 s (pool FPM), erreurs techniques masquées (journalisées), coordonnées 0 acceptées, `curl_close` (déprécié en PHP 8.5) retiré ; plongeurs inconnus d'une plongée archivée journalisés (`dive.unknown_divers`), sans refus.
- Session : changement de compte → application remontée (plus de données de l'ancien compte dans l'onglet) ; échec de connexion Google affiché ; « Nouvelle plongée » : un double appui ne crée plus deux plongées, erreur affichée.
- Hors ligne / réseau faible : délai maximal sur les requêtes (20 s, 90 s pour PDF / CSV, 60 s pour Drive) — un cycle de synchro ne reste plus bloqué ni un item « en cours » ; l'accueil et les archives gardent leur liste si un rafraîchissement échoue ; copie Drive idempotente (un nouvel essai ne crée plus de doublon de fiche).
- Archivage refusé par le serveur : bouton « Revenir à la plongée pour corriger » (`api.dives.cancelArchive` retire le statut `archived` de la file, sinon la première sauvegarde automatique aurait archivé sans nouvelle confirmation).
- Polices auto-hébergées (`public/fonts/`, SIL OFL) : plus de requête vers Google Fonts pour l'application (RGPD), polices disponibles hors ligne.
- Outillage : `npm run typecheck` (TypeScript 7, fichiers `// @ts-check` : `src/domain/types.ts` remis à jour — `melanges`, `nitrox` / `trimix`, `diverId`) et `composer phpstan` (PHPStan 2, niveau 5, `lib/` et `bin/`) en CI ; PHPUnit 13 ; `Json::ok` / `Json::abort` typés `never` ; enum `DiveStatus`. Refactorisation : profil, sites et fiche plongeur découpés, un seul composant `Field`.
- RGPD : plongées archivées conservées 5 ans par défaut puis purgées (`archived_dives_years`, décision du 25/10/2026 ; 0 = jamais) ; la purge (comptes inactifs, clubs échus) n'est plus interrompue par un élément en échec (journalisé `purge.item_failed`).
- Neuf règles sans aucun test couvertes par des cas partagés JS / PHP (`TX_PUBLIC`, `TX_ENCADRANT`, `EXTRA_NX`, `EXTRA_NOT_GP`, `GAS_NONE`, `BASSIN_BAPTEME`, `BASSIN_EFFECTIF`, `AUTO_ENCADREMENT`, `MEDICAL_MISSING`).

### Palanquées : gaz de déco, DTR, date de naissance (22/10/2026)

- Nx > 40 % déclaré avec un autre gaz (air, Nx ≤ 40 %, trimix) = gaz de décompression : plus de contrôle de MOD (A322-92) sur ce gaz, seul le gaz fond est contrôlé (JS et PHP, `palGas`) ; champs « O₂ du gaz fond » / « O₂ du gaz de déco » (`o2` / `o2_deco`), affichés sur la fiche et le PDF ; anciennes saisies (O₂ > 40 % dans le champ unique) reportées en déco (`withDecoO2`).
- DTR prévue proposée de nouveau par défaut : 1 min par tranche de 10 m entamée au minimum (`src/domain/dtr.ts`), suit la profondeur tant que le DP ne l'a pas relevée.
- Code couleur par type de palanquée rétabli (PA autonomie sarcelle, PE guidée indigo, formation / baptême violet ; jamais rouge ni ambre, réservés aux blocages et alertes ; variantes Nuit) : cartes de l'écran Palanquées, cadrans d'exécution et rappel PA / PE / GP de l'accueil (légende ; carte GP en framboise, distincte de PE). Jetons `--c-pa` / `--c-pe` / `--c-form` / `--c-gp`, classes `kind-*` ; fiche imprimée et PDF inchangés (noir et blanc).
- Date de naissance manquante : saisie rapide en popup dès l'ajout du plongeur en palanquée, ou depuis l'alerte (champ JJ/MM/AAAA au clavier numérique, âge affiché en direct).

### Intégration de la branche de production (juin → 5 septembre 2026)

- Fusion de `origin/main` ; inventaire commit par commit : `docs/integration-upstream.md`.
- Structures partagées (`002_workspaces`, appliquée en production) reprises en **clubs** par la migration 007 (un club par structure, membres, club courant, auteurs) ; nos migrations renumérotées 003 → 011 ; plan / vérification automatiques au déploiement (`bin/workspaces-plan.php`) ; `/api/workspaces*` → 410.
- Synchro terrain : items interrompus remis en file, pull périodique, listes annuaire réconciliées, premier rattachement des appareils anciens.
- Fiche : saisie rapide − / + des paramètres de sortie, paliers de déco réalisés (cadran, fiche, PDF) ; PDF lisible en noir et blanc, plus de rouge hors bloquant.
- Archivage jamais bloqué par Google Drive : le serveur archive les PDF, copie Drive facultative (préférence de l'appareil).
- Palanquées côte à côte sur tablette portrait (requêtes de conteneur).
- PHP 8.5 en production (pool dédié à côté du pool « dive », CI 8.2 / 8.5), cache JWKS signé dans l'APCu partagé ; `PdfAutoload` / `psr-log-shim` supprimés.

### Conformité Code du sport (texte consolidé du 08/10/2026)

- Moteur de règles réécrit à partir des annexes III-15 a à III-18 c (`src/domain/cds-tables.ts`, `pal-rules.ts`) et porté à l'identique en PHP ; 95 cas réglementaires partagés JS/PHP (`tests/fixtures/pal-rules.json`), revus de façon indépendante.
- Situations auparavant autorisées à tort désormais bloquées : E1 avec 2 baptêmes, air > 60 m, trimix autonome à 6, âge minimal en autonomie, DP E1/E2 en fosse > 6 m, nitrox en formation, GP à 0-60 m, PpO₂ > 1,6 bar…
- Blocages injustifiés levés : E1/E2 en milieu naturel, panachage d'aptitudes, PA en formation, exploration encadrée par un E sous DP N5, plongeur supplémentaire GP/P4.
- DTR saisie par le DP (plus jamais calculée d'office) ; check-list complétée (A322-78/80/93/97) ; date de naissance et PTH-40.

### Stabilité et données

- Crash de l'étape 4 corrigé ; ErrorBoundary. Plus de perte de données hors-ligne (fusion des données synchronisées, garde-fou serveur 409, outbox fusionnée par entité, état « à revoir »). Service Worker sans cache API ; données locales liées à l'utilisateur et au club.
- PDF générés depuis la base (état d'exécution inclus) ; mode « HTML client » supprimé (SSRF).

### Interface

- Direction « console de bord » : thèmes Soleil / Nuit, carte « cadran » en exécution, palanquées bloquées explicites avec article du Code du sport, Dialog accessible, responsive 320 → 1440, axe-core sans violation.

### Club (léger, compatible import VPDive)

- Clubs, rôles, invitations ; import CSV idempotent ; alertes CACI / licences / mineurs ; archivage serveur des fiches (conservation 1 an, A322-72) ; statistiques ; export et suppression de compte (RGPD).

### Technique et exploitation

- Code front en modules ES dans `src/` ; ESLint ; CI GitHub Actions ; backend PHP 8.2 (php-jwt 7) ; migrations en CLI ; déploiement, sauvegardes et restauration versionnés dans `deploy/` ; `docs/rgpd.md`, `docs/deploy/`.

### Historique antérieur (sprints 1 à 4)

### Added — Structures partagées (branche de production, 04/09/2026 — remplacées par les clubs, cf. `docs/integration-upstream.md`)

- Espaces de travail partagés : plusieurs moniteurs mettent en commun annuaire
  de plongeurs, sites et fiches de sécurité. On rejoint une structure avec un
  code d'invitation, à la connexion ou depuis la topbar.
- `backend/migrations/002_workspaces.sql` : tables `workspaces` et
  `workspace_members`, colonnes `users.kind`, `sessions.workspace_id` et
  `created_by` sur `divers`/`sites`/`dives`.
- `backend/routes/workspaces.php` : liste, join par code (rate-limité), bascule
  de scope, départ ; création et liste globale réservées au super-admin.
- `Auth::current()` résout `scope_id` / `workspace` / `scope` ; refuse toute
  session rattachée à un compte-structure.
- `lib/scope.js` : `purgeLocalScope()` et `switchScope()` — purge IndexedDB,
  snapshots `dp-cache-*` et cache SW `*-api` à chaque bascule, refuse de basculer
  si l'outbox n'est pas vide.
- `screen-workspace.jsx` : sélecteur d'espace après connexion et depuis la topbar.
- Section « Structures » dans l'écran Administration.
- Tests : `tests/scope-purge.test.js` (6 cas) et
  `backend/tests-php/WorkspaceScopeTest.php` (garde-fou : aucune route de données
  ne doit scoper sur `$user['id']`).

### Fixed — Structures partagées

- **`React is not defined` au démarrage** : `lib/net.ts` (hors bundle) référence
  un `React` global que `build.js` avait cessé de fournir en supprimant les
  balises unpkg. Aucun composant ne montait, la page restait sur le fallback
  « Chargement impossible ». `app.jsx` réexpose `window.React`.
- `logout()` purge désormais les caches locaux : sur une tablette partagée, le
  compte suivant ne voit plus l'annuaire du précédent.
- `POST /api/divers` et `/api/sites` refusent en 409 un upsert visant un id
  détenu par un autre espace.
- Les comptes-structure sont masqués de `GET /api/users` et `/api/users/stats`.

### Added — Sprint 4 (sécurité durcie)

- `docs/security/README.md` : vue d'ensemble architecture sécurité + table de surfaces d'attaque.
- `docs/security/gcp-checklist.md` : audit trimestriel GCP (OAuth Consent Screen, OAuth Client, API Keys, Quotas).
- `docs/security/composer-audit.md` : état des dépendances PHP + procédure audit.
- `backend/routes/csp.php` : endpoint POST `/api/csp/report` pour collecter les violations CSP du navigateur.
- `nginx-offline-snippet.conf` : headers HSTS 1 an + preload, Permissions-Policy, COOP, et CSP avec `report-uri`.

### Added — Sprint 3 (refactor + sécurité backend)

- `lib/drive-upload.ts` : helpers `driveGetOrCreateFolder` + `driveUploadFile`, partagés entre `ScreenArchive` et `finalizePendingDrive`.
- `lib/use-auto-save.tsx` : hook React isolé pour l'auto-save debouncé (extrait d'`app.jsx`).
- `Auth::verifyGoogleToken` : vérification JWT RS256 locale via JWKS Google (cache APCu 6h), fallback `tokeninfo` si OpenSSL absent.
- Rate-limit générique sur `/api/dives`, `/api/divers`, `/api/sites` (POST/PATCH/PUT/DELETE) : 120/min/IP.

### Added — Sprint 2 (tests)

- `backend/composer.json` + `backend/phpunit.xml` : scaffold PHPUnit pour le backend.
- 4 suites PHP : `AuthTest`, `CsrfTest`, `DiveDateHelpersTest`, `SyncHelpersTest`.
- `playwright.config.js` + 3 scénarios E2E : `01-home-loads`, `02-dive-create-flow`, `03-offline-resilience`.
- `tests-e2e/README.md` : setup cookies + CI.

### Added — Sprint 1 (quick wins)

- `lib/google-drive.ts` : `getDriveToken({ explicit, timeoutMs })` (cache-first, scope `drive.file`) + `getCsrfToken()`.
- `lib/storage-keys.ts` : `STORAGE_KEYS`, `COOKIE_KEYS`, `TTL` centralisés.
- SRI sur jsPDF 2.5.1 + html2canvas 1.4.1 dans `DP Assistant.html`.
- 9 nouveaux tests `tests/google-drive.test.js`.

### Changed

- `screen-home.tsx` : suppression de la **pré-autorisation Drive silencieuse au load**. Le token Drive n'est demandé qu'au clic « + Nouvelle plongée ». Économise une requête GIS pour 100 % des sessions admin / consultation.
- `screen-archive.tsx` : `doArchive` + `finalizePendingDrive` utilisent désormais le helper centralisé `window.getDriveToken`. Suppression de ~70 lignes de duplication.
- `api.ts`, `lib/sync.ts`, `lib/offline-api.ts` : utilisent `window.getCsrfToken` au lieu de regex inline.
- `auth-context.tsx`, `app.jsx` : clés `localStorage` via `STORAGE_KEYS`.
- `TESTING.md` : compteur 120 → 185+ tests, nouvelles suites listées.

### Fixed

- État `driveAuth` fragile (`setTimeout 4000` à l'idle) supprimé : remplacé par une logique synchrone à l'action utilisateur.

---

## Versions antérieures

L'historique avant ce changelog vit dans `git log`. Quelques étapes clés :

- **2026-06-12** : fiche PDF — bloc paramètres complémentaires + coords secours.
- **2026-06-11** : phase offline 2 — outbox + sync + lifecycle prepared/in_progress/archived.
- **2026-05-28** : phase offline 1 — Service Worker, IndexedDB, snapshot offline 7 jours.
- **2026-05-26** : v1.0 — Google OAuth, annuaire plongeurs/sites, fiche A322-72.
