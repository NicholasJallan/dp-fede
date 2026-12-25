-- Migration 015 — Une fiche de sécurité commencée ne se perd jamais.
--
-- 1. dives.revision / revision_device : numéro de version du contenu
--    (réponses, palanquées, suivi) et appareil de la dernière écriture. Une
--    écriture fondée sur une version dépassée par un AUTRE appareil est
--    refusée (409 REVISION_CONFLICT) au lieu d'écraser.
-- 2. dives.ecarts : écarts aux règles d'une plongée réellement effectuée,
--    relevés à l'archivage et imprimés sur la fiche (liste JSON).
-- 3. dive_events : journal en ajout seul (versions successives et versions
--    refusées, compressées). Suit la plongée : supprimé avec elle.
-- 4. Contrainte : une plongée en cours ne peut pas être masquée, quelle que
--    soit la requête.
--
-- Additive : l'ancien code continue de fonctionner. Rejouable (IF NOT EXISTS).

ALTER TABLE dives ADD COLUMN IF NOT EXISTS revision INT UNSIGNED NOT NULL DEFAULT 1;
ALTER TABLE dives ADD COLUMN IF NOT EXISTS revision_device CHAR(36) NULL;
ALTER TABLE dives ADD COLUMN IF NOT EXISTS ecarts TEXT NULL;

CREATE TABLE IF NOT EXISTS dive_events (
    id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    dive_id    VARCHAR(36)  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
    club_id    CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    user_id    INT UNSIGNED NULL,
    device_id  CHAR(36)     NULL,
    revision   INT UNSIGNED NOT NULL,
    kind       ENUM('created','saved','started','archived','refused','deleted','restored') NOT NULL,
    digest     CHAR(40)     NULL,
    state      MEDIUMBLOB   NULL,
    created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_dive_events_dive (dive_id, id),
    CONSTRAINT fk_dive_events_dive FOREIGN KEY (dive_id) REFERENCES dives (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Une plongée partie puis masquée par l'ancien code redevient visible.
UPDATE dives SET deleted_at = NULL WHERE status = 'in_progress' AND deleted_at IS NOT NULL;

ALTER TABLE dives ADD CONSTRAINT IF NOT EXISTS chk_dives_started_visible
    CHECK (status <> 'in_progress' OR deleted_at IS NULL);
