# Données, cycle de vie et synchronisation — contrats

Résumé et règles : `CLAUDE.md`. Codes d'erreur stables et rôles : `docs/api-club.md`.

## Plongées

- **Cycle de vie** : `status ENUM('prepared','in_progress','archived')`, colonnes `planned_at`, `started_at`,
  `closed_at`, `deleted_at`. Créée `prepared` au clic « + Nouvelle plongée » ; → `in_progress` au premier
  `heuresDebut` posé (`src/app/hooks/use-dive-lifecycle.ts`) ; → `archived` à l'étape 5, sans dépendre de Google
  Drive (le serveur archive les PDF ; la copie Drive est une préférence de l'appareil,
  `src/api/drive-preference.ts`, clé `dp-drive-export`). PATCH rétrograde ignoré une fois la
  plongée commencée. **Commencée = jamais perdue** : `DiveSafety` ↔ `src/offline/dive-safety.ts`, contrat dans
  `docs/api-club.md`.
- **Écritures** : `backend/lib/DiveService.php` (`create`, `patch`, `rulesInput`, `rulesErrors`) ; les routes
  traduisent seulement `DiveRefusal` en JSON. Règles dures validées sur l'état fusionné à chaque passage en
  `archived` seulement : une plongée partie est archivée avec ses `ecarts`, une plongée jamais partie est refusée. Tests : `DiveServiceTest` (RecordingPdo).
- **Archivée = figée** : `render_state` modifié → 422 `ARCHIVED_IMMUTABLE` (seul `drive_link` reste
  modifiable) ; `closed_at` posé par le serveur (base de la conservation légale, avec `created_at`).
- `dives.date_plongee` est un `DATETIME` ; le front échange du `YYYY-MM-DDTHH:mm`
  (`backend/lib/DiveDates.php::toMysql/fromMysql`).
- **`render_state.abandons`** : plongeurs qui n'ont pas plongé, `{ "<palId>-<diverId ou id>": { heure, motif } }`
  (même clé que `pressions`) ; palanquée non plongée = tous ses membres. Lu par les règles d'archivage, les
  participants, le quota du jour et les fiches PDF : `src/domain/abandons.ts` ↔ `backend/lib/Abandons.php`.
- **`render_state`** : `{ pressions, realises, heuresDebut, departs, heuresFin, abandons, checked, comments }` ;
  `departs[palId]` = instant exact (ms) de la mise à l'eau (chronomètre) ; `heuresDebut` en « HH:MM » pour la
  fiche ; `realises[palId]` = `{ duree, profMax, dtr, commentaire, paliers: {9,6,3}, confort: {on, profondeur,
  duree} }` (paliers : `src/domain/paliers.ts` ↔ `PdfRender::formatPaliers`, `tests/fixtures/paliers.json`).
  Écrit dans **`dive_runtime_state`** `(dive_id PK FK, state MEDIUMTEXT, updated_at)` par PATCH : ne touche pas
  `dives.updated_at` (curseur de sync préservé) ; GET `/api/dives/:id` fait un LEFT JOIN (COALESCE avec
  `dives.render_state`, colonne gardée). Lu par les templates PHP (`fiche.php`, `checklist.php`) ;
  `finalizePendingDrive` fait un flush PATCH avant de demander le PDF.
- **Auto-save** (`src/offline/use-auto-save.tsx`) : debounce 500 ms vers `api.dives.update(id, { answers,
  palanquees, render_state })` ; flush immédiat au retour accueil (`flushSave`) et à `loadDive`.
- `diveMode` (`useAppController`, `src/app/App.tsx`) : `'prepare'` (étapes 1-3) ou `'execute'` (3-5) ; la
  check-list filtre ses phases selon le mode.
- **Plan de secours** : `sites.acces_secours`, `sites.caisson` → `answers.site_acces_secours`, `site_caisson`,
  `site_coords` (`screen-profil.tsx`), bloc « Conduite à tenir » de la fiche/PDF. Bouton « ☎ URGENCE » en mode
  `execute` (`App.tsx` + `UrgenceModal.tsx`). `answers.urgence_num` recalculé selon le pays du site
  par `resolveUrgenceNumber` (`emergency.ts` ↔ `Emergency.php`, `tests/fixtures/emergency.json`) tant que
  `answers.urgence_manuel` n'est pas posé ; **jamais de « 18 » en dur**.

## Annuaire, sites, idempotence

- `divers`, `sites` et `dives` font du **soft-delete** (`deleted_at`) pour propager la suppression via
  `GET …?since=` ; sans `?since=`, la liste les exclut ; champ `deleted: bool`.
- `POST /api/divers` et `/api/sites` acceptent un `id` (UUID v4 client) : collision → UPSERT limité au club
  (`SyncHelpers::clubScopedUpsert`), réactive un soft-delete ; `id` d'un autre club → 404.
- `dives.client_uuid` : index unique `(club_id, client_uuid)`. Déjà porté par une plongée active du club → 200
  `{ id, duplicate: true }` ; par une plongée d'un autre club ou supprimée → 409 `CLIENT_UUID_CONFLICT`.
  L'outbox ne compte un 409 comme succès que si `duplicate: true`.

## Hors ligne et synchronisation

- `src/offline/net.ts` : `netStatus()`, `startNetMonitor()` ; hook `useOnline()`. `offline-store`, `outbox`,
  `sync` exportent un singleton **et** une fabrique (`createOfflineStore`, `createOutbox`, `createSync`) pour
  les tests.
- Auth hors ligne : `authMode = 'offline'` si `/api/auth/me` échoue mais qu'un snapshot `dp-last-user` < 7 j
  existe. Session serveur 7 jours (`Auth::TTL`), refresh glissant à 3,5 j restants, CSRF alignée.
- **Outbox** : kinds `dive|diver|site` × `create|update|delete`, handlers dans `src/offline/sync.ts`
  (`DEFAULT_HANDLERS`). Chaque item porte `club_id` et est rejoué avec l'en-tête **`X-DP-Club`** : il reste
  dans son club ; pas de coalesce entre clubs. 403 hors CSRF/origine → item « à revoir », comme 400/404/422.
- **Synchro terrain** : `outbox.recoverInflight()` au démarrage ; pull toutes les 60 s onglet visible ;
  listes réconciliées (`listWithFallback`) ; premier rattachement d'un appareil ancien : seules les lignes non
  envoyées sont gardées (`purgeSyncedClubData`).
- **Changement de club** : `bindLocalDataToClub` (`src/offline/club-scope.ts`) purge annuaire, sites,
  plongées et curseurs de l'ancien club (outbox conservée) puis émet `dp:clubChanged`. Déclenché par
  `/api/auth/me`, `useClub().switchClub` / `acceptInvitation`, et `GET /api/sync/state`. Le dépôt Drive n'est
  pas un kind d'outbox (jeton interactif) : `finalizePendingDrive` (`screens/archive/finalize-pending-drive.ts`), relancé depuis
  l'accueil ; jamais hors ligne.

## Clubs

Annuaire (`/api/clubs`, `lib/ClubDirectory.php`, `lib/ClubJoinRequest.php` ↔ `src/club/directory.ts`) :
rejoindre sur demande (acceptée par un responsable, qui choisit le rôle) ou créer. Nom (sans casse ni accents),
numéro de club et SIRET / N° TAHITI uniques parmi les clubs actifs (index UNIQUE sur colonnes générées). Clubs
personnels jamais nommés : hors annuaire ; supprimés (s'ils sont vides) quand l'utilisateur crée un club ou
accepte une invitation, mais **conservés** quand un responsable accepte sa demande (saisies hors ligne possibles
en file pour ce club).
