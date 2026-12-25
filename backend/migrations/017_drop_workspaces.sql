-- Migration 017 — Retrait des anciennes structures partagées (migration 002,
-- créées pour le stage BEPPA d'Hendaye), devenues des clubs en migration 007.
--
-- Le compte technique qui portait leurs données n'a plus aucune ligne à lui ;
-- les tables et colonnes ne sont plus lues. Les plongées, plongeurs et fiches
-- ne sont pas concernés : ils appartiennent aux clubs.
-- Rejouable (IF EXISTS).

DROP TABLE IF EXISTS workspace_members;
DROP TABLE IF EXISTS workspaces;
DELETE FROM users WHERE kind = 'workspace';
ALTER TABLE users DROP COLUMN IF EXISTS kind;
ALTER TABLE sessions DROP COLUMN IF EXISTS workspace_id;
ALTER TABLE clubs DROP INDEX IF EXISTS uq_clubs_legacy_workspace;
ALTER TABLE clubs DROP COLUMN IF EXISTS legacy_workspace_id;
