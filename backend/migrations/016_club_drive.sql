-- Migration 016 — Dépôt des fiches archivées dans le Google Drive du club, par
-- le serveur (plus par le navigateur du DP).
--
-- 1. club_drives : un Drive par club, relié une fois par un responsable. Le
--    jeton Google est chiffré (AES-256-GCM, clé dans /etc/dp-fede/drive.key) ;
--    il n'est lisible ni dans la base ni dans ses sauvegardes.
-- 2. drive_uploads : file d'attente. Une ligne par document, réessayée jusqu'au
--    succès. sha256 = empreinte archivée, comparée à celle calculée par Google.
-- 3. dives.drive_status : état affiché (NULL = club sans Drive relié).
--
-- Additive et rejouable.

CREATE TABLE IF NOT EXISTS club_drives (
    club_id       CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
    account_email VARCHAR(255) NULL,
    token         VARBINARY(2048) NOT NULL,
    folder_id     VARCHAR(128) NULL,
    status        ENUM('linked','error') NOT NULL DEFAULT 'linked',
    last_error    VARCHAR(300) NULL,
    linked_by     INT UNSIGNED NULL,
    linked_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (club_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS drive_uploads (
    id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    dive_id         VARCHAR(36)  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
    club_id         CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
    type            VARCHAR(20)  NOT NULL,
    sha256          CHAR(64)     NOT NULL,
    status          ENUM('pending','done') NOT NULL DEFAULT 'pending',
    attempts        INT UNSIGNED NOT NULL DEFAULT 0,
    next_attempt_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_error      VARCHAR(300) NULL,
    file_id         VARCHAR(128) NULL,
    web_link        VARCHAR(500) NULL,
    created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    done_at         DATETIME     NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_drive_uploads_doc (dive_id, type),
    INDEX idx_drive_uploads_queue (status, next_attempt_at),
    INDEX idx_drive_uploads_club (club_id, status),
    CONSTRAINT fk_drive_uploads_dive FOREIGN KEY (dive_id) REFERENCES dives (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE dives ADD COLUMN IF NOT EXISTS drive_status ENUM('pending','ok') NULL;
