# DP Assistant

Outil d'aide au Directeur de Plongée (FFESSM / Code du Sport, et Polynésie française). Frontend React 19 +
esbuild ; backend PHP 8.6-FPM (pool dédié `dp-fede`, socket `/run/php/php8.6-fpm-dp-fede.sock`) + MariaDB sur le
Raspberry Pi (règles communes : `~/.claude/CLAUDE.md`). Ne jamais modifier les pools `dive` / `shop` ni un
réglage global de php8.6-fpm. `composer.json` : `php >= 8.5` (`config.platform.php = 8.5.11`) ; CI en 8.6.

Docs, à lire avant de toucher au domaine concerné :

- `RULES.md` (règles métier et leurs sources), `docs/domaine.md` (catalogue du domaine, Polynésie), `doc/`
  (textes réglementaires) ;
- `docs/donnees-et-synchro.md` (cycle de vie, `render_state`, outbox, hors ligne), `docs/api-club.md` (rôles,
  codes d'erreur), `TESTING.md` ;
- `docs/deploy/README.md` (déploiement, sauvegardes), `docs/deploy/nginx.md` (clé Maps, CSP, certificat).

## Commandes

```bash
npm run build           # dist/ (node build.js) ; npm run dev = watch
npm test                # node --test, sans dépendance NPM
npm run typecheck       # TypeScript strict sur src/ (types du domaine : src/domain/types.ts) ; npm run lint
cd backend && composer phpstan   # niveau 5 sur lib/, bin/, index.php, routes.php ; PHPUnit tourne en local et en CI
npm run test:e2e:local  # build + dist/ sur :8765 + smoke Playwright (API simulée)

bash deploy/deploy-frontend.sh [--dry-run]   # build + rsync dist/
bash deploy/deploy-backend.sh [--dry-run]    # release → composer install --no-dev → backup → migrations → bascule
```

- `dist/` est ignoré par git : toujours déployer par le script. Ne jamais déployer `backend/config.php` (la
  config vit dans `/etc/dp-fede/config.php`).
- Recette après déploiement, dans une base jetable (`dp_recette_dives`, jamais `dp_fede`) :
  `scp deploy/recette-dives.php pi@bullesenvalais.ch:/tmp/ && ssh pi@bullesenvalais.ch sudo php8.6 /tmp/recette-dives.php`.
  Toute l'API par HTTP, PDF compris : `deploy/recette-http.php <backend> <sortie>` (base `dp_recette_http`), à lancer
  sur deux versions puis comparer par `diff`. Le PHP du Pi n'a pas `pdo_sqlite` : pas de PHPUnit sur le Pi.
- Migrations : `php backend/bin/migrate.php` (`--status`), lancé par le déploiement. Purge RGPD et sessions :
  `backend/bin/purge.php` (cron, `deploy/cron.example`). `pi-scripts/` (non versionné, secrets) est obsolète :
  utiliser `deploy/`.

## Accès

https://dp-fede.bullesenvalais.ch · frontend `/var/www/html/dp-fede/` · backend `/var/www/dp-fede-api/` ·
MariaDB `dp_fede` / `dp_fede_user@localhost` · nginx `/etc/nginx/sites-available/dp-fede` (fichier propre) ·
GitHub `NicholasJallan/dp-fede` · Google OAuth client
`813155202106-jlddu3nmfuq552p9673odcegrf5kuke7.apps.googleusercontent.com` (projet `api-project-813155202106`).

## Architecture

```
index.html, public/ (sw.js, inline-boot.js, manifest, icônes, fonts/)   copiés tels quels dans dist/
src/app/        shell : main.tsx (entrée → dist/app.js + chunks/), bootstrap.ts, App.tsx, hooks/, components/
src/screens/    un écran par fichier ; sous-dossiers club/, import/, stats/, alerts/, archives/, account/
src/components/ ui, formulaires (diver-form + diver-payload pur), dialogues, toasts
src/auth/  src/club/  (club-context : useClub, can(perm) ; permissions.ts = miroir de Club::PERMISSIONS)
src/domain/     règles métier pures (index.ts ré-exporte tout) ; pf/ = domaine Polynésie
src/offline/    net, offline-store, outbox, sync, club-scope, use-online, use-auto-save
src/api/        api.ts, google-drive, drive-upload, storage-keys, club-header (X-DP-Club)
backend/        index.php, routes.php (table des routes : droit et CSRF), lib/ (Http/, Controllers/, Clubs/,
                Cds/ = règles du Code du sport ↔ src/domain/cds/), migrations/NNN_*.sql, templates/ (PDF), bin/
```

- Plus aucun global `window.*` partagé : les modules s'importent. Hors bundle : `inline-boot.js`
  (`window.GOOGLE_CLIENT_ID`, `__gmapsReady`, enregistrement du SW), Google Identity Services, Google Maps.
- Amorçage (`src/app/bootstrap.ts`) : `startNetMonitor()` → `decorateApiForOffline(api)` (décore le singleton
  en place) → `sync.start()` au tick suivant → capture de `#invitation=…`.
- Auth Google (GIS), pas de mot de passe ; cookie HttpOnly SameSite=Lax + CSRF double-submit ; premier
  utilisateur = admin. Données **par club** ; rôles responsable / dp / encadrant / lecture : le front masque via
  `can(perm)`, le serveur tranche (403). Super-administrateur : `SUPER_ADMIN_EMAIL` (`src/auth/super-admin.ts`
  ↔ `Auth::SUPER_ADMIN_EMAIL`) ; le rôle DB `admin` ne donne pas accès à `/api/users/*`
  (`Auth::requireSuperAdmin()`).

## Domaine (`src/domain/`)

- `questions` (sections A–G, `when`), `checklist` (2 phases, `matchCondition` de `conditions`), `levels`,
  `aptitudes` (aptitudes, `getDpMaxDepth`, bonus formation, `getPalType`, mélanges), `encadrement`
  (`encadrantLevel`, `diverForCadre`, `DIPLOMES_PRO`), `milieu` (`getMilieuType`, `isMilieuNaturel`,
  `reglesMilieuNaturel`), `pal-rules` (`validatePal`) + `pal-helpers` (mode, gaz, qualifications),
  `depth-clamp` (`computePalHardLimit`, `clampProfMax`), `dtr`, `fiche` (`sortMembresForFiche`), `cds-tables`,
  `cds-articles`, `reglementation`, `emergency`, `paliers`, `jurisdiction`, `rules-for`.
- Graphe d'import sans cycle : `pal-helpers` ← `aptitudes` ← `pal-rules` (`pal-helpers` indépendant d'`aptitudes`).

## Règles

- **Parité JS ↔ PHP par fixtures partagées** : toute règle portée des deux côtés se modifie des deux côtés et
  passe ses cas communs (`tests/fixtures/*.json`, lus aussi par PHPUnit — ne pas les déplacer) :
  `validatePal` (`pal-rules.json`), check-list (`checklist.ts` ↔ `backend/lib/ChecklistRules.php`, ids, textes,
  conditions ; `checklist.json`), juridiction, paliers, urgence, « n'a pas plongé »
  (`abandons.json`), domaine PF (`pal-rules-pf.json`,
  `pf-equivalences.json`, `checklist-pf.json`).
- **Un seul plafond de profondeur** : `computePalHardLimit` (`depth-clamp.ts`).
- **Juridiction = celle du LIEU** : `resolveJurisdiction(pays du site, juridiction du club)` (PF/PYF → 'PF',
  autre pays → 'FR', inconnu → `clubs.jurisdiction`) ; le serveur la recalcule depuis le site enregistré
  (`DiveService::diveJurisdiction`, jamais `answers.jurisdiction`). Front : `useDiveRules(answers)`.
- **Aiguillage** : les écrans de plongée passent par `rulesFor(j)` (`rules-for.ts` ↔ `RulesFor::forJurisdiction`),
  jamais par les fonctions FR directement (`getDiverAptitudes`, `computePalHardLimit`…). Codes d'issue PF
  préfixés `PF_`. Domaine PF : `src/domain/pf/` ↔ `backend/lib/Pf*.php` ; en PF, pas de cadre SCA du Code du
  sport ; documents PF via `DivePdf::templateFor` → `fiche-pf.php`.
- **Niveau encadrant selon le cadre** : en structure commerciale (`structure_type = 'sca'`), seul le diplôme
  pro compte (`encadrantLevel`). Appliqué à l'**entrée** des écrans (`useDiveDivers` → `diverForCadre`, niveau
  saisi gardé dans `niveau_encadrant_annuaire`, relu par `diverToForm` avant écriture) et côté serveur
  (`Encadrement::applyToRow`). Le domaine lit `niveau_encadrant` sans connaître le cadre : ne jamais lui passer
  l'annuaire brut. En SCA, seul un diplômé d'État est DP (`dp_diplome_pro_requis` → `DP_DIPLOME_PRO`).
  `DEJEPS` = E3, `DEJEPS-E4` = avec certificat complémentaire ; MF1/MF2/BEPPA sont fédéraux.
- **Dérivations automatiques — ne pas re-questionner l'utilisateur** : `answers.milieu`, `depart_bord`,
  `depart_bateau` ← site sélectionné (`screen-profil.tsx`) ; `answers.activite` ← palanquées
  (`screen-palanquees.tsx` : Enseignement / Exploration / Mixte) ; `dp_qual` / `dp_nom` ← plongeur DP ;
  `isExploration` = `answers.dp_qual === 'N5'` (pas dérivé d'`activite`).
- **Schéma** : nouvelle modification = nouveau fichier `backend/migrations/NNN_*.sql`. `002_workspaces.sql` est
  appliqué en production et ne doit **jamais** changer (empreinte vérifiée par `MigratorTest`). Les
  anciennes structures partagées (`workspaces`, `users.kind`) ont été retirées par la migration 017.
- **Clé Google Maps** : `index.html` ne contient que le placeholder `__GOOGLE_MAPS_API_KEY__`, jamais une clé
  `AIza…` (nginx l'injecte : `docs/deploy/nginx.md`).
- **Service Worker** : `VERSION` de `public/sw.js` vaut `__SW_VERSION__` et est remplacée au build par un hash
  de `dist/` : ne jamais la modifier. Tout fichier statique servi hors `app.js` → `PRECACHE_URLS`. Icônes
  référencées avec `?v=N` dans `index.html`, `site.webmanifest` et `PRECACHE_URLS` : incrémenter partout.
- Nouvelle API appelée par `fetch()` → `connect-src` de la CSP (sinon « Failed to fetch » muet).
- Dates calendaires (âge, validité) : `calendarDate` (minuit local) ; `new Date('AAAA-MM-JJ')` est en UTC, la
  veille à Tahiti (`tests/timezone.test.js`).
- APCu est partagé par tous les pools : clés préfixées `dp_fede:`.

## Pièges connus

- Nouvelle classe dans `backend/lib/` : `composer dump-autoload` avant de lancer les tests (classmap).
- `getMilieuType()` est insensible à la casse (valeurs de sites 'Lac', 'Carrière').
- `.main` (`src/styles/styles.css`) est pleine largeur, sans `max-width` ni `margin: auto` (sinon le contenu se
  décale par rapport à la topbar et au stepper).
- Carte du sélecteur de sites absente après une modification nginx : vérifier que `sub_filter` est dans le bloc
  `location ~* \.(?:html|js|jsx|css)$`.
