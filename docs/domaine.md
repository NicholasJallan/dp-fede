# Domaine — catalogue détaillé

Résumé et règles : `CLAUDE.md`. Règles métier et leurs sources : `RULES.md`.

## Modules de `src/domain/`

Modules purs dans `src/domain/` (ré-exportés par `src/domain/index.ts`) :

- `QUESTIONS` (`questions.ts`) — sections du questionnaire (A, B, C, E, F, G), questions conditionnelles (`when`)
- `CHECKLIST_RULES` (`checklist.ts`) — 2 phases (préparation / sur site avant mise à l'eau), items conditionnels (`when`) ; `matchCondition(when, answers)` (`conditions.ts`)
- `LEVELS` / `STRUCTURE_LABELS` (`levels.ts`) — libellés des niveaux FFESSM (flag `canBeDP`) et des structures
- `APTITUDE_MAP` (`aptitudes.ts`) — mapping niveau → aptitudes mandatory/optional
- `REGLEMENTATION` (`reglementation.ts`), `CDS_ARTICLES` / `parseCdsRefs` (`cds-articles.ts`), `getEmergencyInfo` (`emergency.ts`)
- `CDS` (`cds-tables.ts`) — tableaux des annexes III-15 a à III-18 c
- `encadrantLevel(diver, cadrePro)`, `diverForCadre`, `isCadrePro(structureType)`, `DIPLOMES_PRO` (`encadrement.ts`) — niveau encadrant retenu selon le cadre associatif / commercial
- `getMilieuType(milieu)` (`milieu.ts`) — normalise 'En mer'/'Lac'/'Carrière'/'Piscine'/'Fosse' → 'mer'/'lac'/'piscine'/'fosse'
- `isMilieuNaturel(milieu)` (`milieu.ts`) — vrai en mer/lac/carrière, faux en piscine/fosse ; sert à masquer les questions et items de check-list sans objet en bassin (météo, marée, bouée)
- `reglesMilieuNaturel(answers)` (`milieu.ts`) — vrai aussi pour une piscine / fosse de plus de 6 m (A322-98, fosse de profondeur inconnue présumée > 6 m) ; conditionne les items réglementaires de check-list (tables de déco, équipement, parachute). la check-list du PDF (`backend/templates/checklist.php`) lit `backend/lib/ChecklistRules.php`, portage de `checklist.ts` : toute modification de la check-list se fait des deux côtés (ids, textes, conditions), contrôlé par `tests/checklist-php.test.js` et les scénarios partagés `tests/fixtures/checklist.json` (PHPUnit `ChecklistRulesTest`)
- `getDiverAptitudes(diver, isExploration, palContext)` (`aptitudes.ts`) — aptitudes disponibles pour un plongeur ; `palContext` (optionnel) apporte le bonus formation selon l'enseignant de la palanquée
- `getDpMaxDepth(palType, dp)` (`aptitudes.ts`) — profondeur max autorisée pour un DP selon le type ('formation'/'exploration') ; 0 = type interdit ; DP E3 : enseignement 40 m, exploration 60 m (trimix 40 / 70 m) — `DP_QUALIF.airEnseignement`, contrôlé par `checkDp` (`DP_DEPTH`). Texte de référence des annexes III-15 a / b (arrêté du 24/11/2025) : `doc/`
- `getFormationBonusAptitudes(diver, maxEnsLevel)` (`aptitudes.ts`) — aptitudes PE bonus accordées en formation selon l'enseignant présent
- `aptitudeMaxDepth(aptitude)` (`aptitudes.ts`) — profondeur max (m) associée à une aptitude (Baptême=6, PE20=20, …)
- `getPalType(membres)` (`aptitudes.ts`) — type de palanquée : 'bapteme'/'formation'/'guidee'/'exploration'
- `getAvailableMelanges(dp)` (`aptitudes.ts`) — mélanges autorisés selon les qualifications du DP
- `sortMembresForFiche(membres)` (`fiche.ts`) — tri canonique des membres pour la fiche (encadrant → GP → … ; 2ᵉ GP en serre-file)
- `validatePal` (`pal-rules.ts`, règles) ; `derivePalMode`, `isBassinDerogation`, `hasGasQual`, `highestGasQual` / `gasQualSummary` (qualification affichée = la plus haute de chaque famille, jamais selon l'ordre de saisie), `palGas` (rôle fond / déco des mélanges : Nx > 40 % avec un autre gaz = déco, sans MOD), `withDecoO2`, contexte de palanquée (`pal-helpers.ts`, ré-exportés par `pal-rules.ts`) ; `computePalHardLimit`, `clampProfMax` (`depth-clamp.ts`) ; `minDtr`, `dtrForProf` (`dtr.ts`, DTR prévue ≥ 1 min / 10 m)
- Graphe d'import sans cycle : `pal-helpers` ← `aptitudes` ← `pal-rules` (garder `pal-helpers.ts` indépendant d'`aptitudes.ts`).

## Polynésie française (loi du pays n° 2017-44, arrêté n° 199 CM)

Une seule appli ; seul le domaine réglementaire est doublé. Textes de référence dans `doc/` (arrêté consolidé ; liste d'homologation : arrêté n° 2391 CM du 01/12/2025).

- **Juridiction d'une plongée = celle du LIEU** : `resolveJurisdiction(pays du site, juridiction du club)` (`src/domain/jurisdiction.ts` ↔ `Jurisdiction.php`, `tests/fixtures/jurisdiction.json`) ; pays PF/PYF → 'PF', autre pays → 'FR', pays inconnu → `clubs.jurisdiction` (migration 012, choisie par le responsable dans l'écran Club). Le serveur la recalcule depuis le site enregistré (`DiveService::diveJurisdiction`, jamais `answers.jurisdiction`). Front : `useDiveRules(answers)` (`src/app/hooks/use-dive-rules.ts`) → `{ jurisdiction, rules, ruleAnswers (avec structure_type du club), lucratif }`.
- **Aiguillage** : `rulesFor(j)` (`src/domain/rules-for.ts`) ↔ `RulesFor::forJurisdiction` : `validatePal`, `checklistRules` et une API commune aux écrans (`rolesFor`, `palHardLimit`, `dpMaxDepth`, `palMode`, `palType`, `availableMelanges`, `isDpCandidate`, `isEnseignantRole`). Les écrans de plongée ne doivent pas importer directement les fonctions FR (getDiverAptitudes, computePalHardLimit…).
- **Domaine PF** (`src/domain/pf/` ↔ `backend/lib/Pf*.php`) : `pf-profile` (profil PF du plongeur : colonne JSON `divers.pf`, migration 013 ; déduction FFESSM → PF par les annexes I-III, VII-IX, lettre du texte : PA-40 au P2 ; la saisie du DP prime liste par liste), `pf-roles`, `pf-rules` (air, annexes X et XI ; homologation LP 5 / LP 18 ; stagiaires ; espace aquatique restreint art. 7), `pf-gas-rules` (nitrox / trimix, annexes XII-XV, PpO₂ 1,6, PpN₂ 5 / 4 bar, `pal.he`), `pf-ui` (rôles, plafonds, dérogation formation jusqu'à 60 m `pal.derogation_formation_60`), `pf-checklist` (↔ `PfChecklistRules`). Cas communs JS + PHP : `tests/fixtures/pal-rules-pf.json`, `pf-equivalences.json`, `checklist-pf.json`. Codes d'issue PF préfixés `PF_`.
- **Rôles en palanquée PF** : `PE-12…PE-50`, `PA-12…PA-50`, `GP-40/50`, `ENS-06…ENS-50`, `Débutant`, `Baptême` ; DP : fonctions `DP-40…DP-120`. En formation, l'élève garde son aptitude acquise (annexe XI dit jusqu'où l'enseignant l'emmène).
- **Encadrement rémunéré** : structure `sca` ou `patente` (type de structure PF) → tous rémunérés ; sinon case `remunere` du membre (et `answers.dp_remunere`), sinon `pf.patente`. Rémunéré sans `diplome_homologue` → `PF_HOMOLOGATION(_DP)`. En PF, pas de cadre SCA du Code du sport (`diverForCadre` / `Encadrement::applyToRow` non appliqués).
- **Documents** : `DivePdf::templateFor` → `fiche-pf.php` (feuille de palanquée de l'annexe XX) en PF ; check-list PDF via `$checklistRules`. Urgence PF : 15 (SAMU), JRCC Tahiti +689 40 54 16 16, VHF 16. Questions PF du profil (`when` sur `jurisdiction === 'PF'`) : nuit, dérive, passe, navire, immatriculation, O₂ en litres.
- Dates calendaires (âge, validité des certificats) : `calendarDate` (minuit LOCAL) — `new Date('AAAA-MM-JJ')` est en UTC, la veille à Tahiti (`tests/timezone.test.js`, TZ=Pacific/Tahiti).
