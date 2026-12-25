<?php
declare(strict_types=1);

/**
 * Drive du club : relié une fois par un responsable, il reçoit ensuite chaque
 * fiche de sécurité et check-list archivées. Le dépôt est fait par le serveur
 * (bin/drive.php, toutes les deux minutes) et réessayé jusqu'au succès : il ne
 * dépend plus du navigateur ni de l'appareil du DP.
 */
final class ClubDrive
{
    private const FOLDER        = 'dp-fede';
    private const LOCK          = 'dp_fede_drive';
    private const RETRY_BASE_S  = 60;
    private const RETRY_MAX_S   = 21600; // 6 h
    private const FILE_LABELS   = ['fiche' => 'fiche-securite', 'checklist' => 'checklist'];

    // ── Liaison ─────────────────────────────────────────────────────────────

    /** Relie (ou relie de nouveau) le Drive et met en file les fiches sans copie. */
    public static function link(string $clubId, int $userId, string $code): void
    {
        $tokens = GoogleDrive::exchangeCode($code);
        if (!in_array(GoogleDrive::SCOPE, explode(' ', $tokens['scope']), true)) {
            throw new DiveRefusal(422, "L'accès à Google Drive n'a pas été accordé : cochez la case dans la fenêtre Google", 'DRIVE_SCOPE_MISSING');
        }
        if ($tokens['refresh_token'] === null) {
            throw new DiveRefusal(409, "Google n'a pas donné d'accès durable : retirez « DP Assistant » dans les connexions de votre compte Google, puis recommencez", 'DRIVE_CONSENT_NEEDED');
        }
        $email = GoogleDrive::accountEmail($tokens['access_token']);
        Db::q(
            "INSERT INTO club_drives (club_id, account_email, token, linked_by) VALUES (?,?,?,?)
             ON DUPLICATE KEY UPDATE folder_id=IF(account_email <=> VALUES(account_email), folder_id, NULL),
                 account_email=VALUES(account_email), token=VALUES(token), linked_by=VALUES(linked_by),
                 status='linked', last_error=NULL, linked_at=NOW()",
            [$clubId, $email, DriveSecrets::encrypt($tokens['refresh_token'], $clubId), $userId]
        );
        self::enqueueMissing();
        self::retryNow($clubId);
    }

    /** Délie : jeton effacé puis retiré chez Google, file vidée. Les fichiers déposés restent dans le Drive. */
    public static function unlink(string $clubId): void
    {
        $tokens = self::tokens('club_id=?', [$clubId]);
        Db::transaction(static fn(PDO $pdo): int => self::forgetClub($pdo, $clubId));
        self::revoke($tokens);
    }

    /** Lignes du club (dans la transaction de l'appelant). Retourne le nombre de liaisons retirées. */
    public static function forgetClub(PDO $pdo, string $clubId): int
    {
        $pdo->prepare("DELETE FROM drive_uploads WHERE club_id=? AND status='pending'")->execute([$clubId]);
        $pdo->prepare("UPDATE dives SET drive_status=NULL WHERE club_id=? AND drive_status='pending'")->execute([$clubId]);
        $st = $pdo->prepare('DELETE FROM club_drives WHERE club_id=?');
        $st->execute([$clubId]);
        return $st->rowCount();
    }

    /** Le Drive relié est celui d'une personne : il est délié quand elle quitte le club (ou l'application). */
    public static function unlinkUser(int $userId, ?string $clubId = null): void
    {
        $rows = $clubId === null
            ? Db::all('SELECT club_id FROM club_drives WHERE linked_by=?', [$userId])
            : Db::all('SELECT club_id FROM club_drives WHERE linked_by=? AND club_id=?', [$userId, $clubId]);
        foreach ($rows as $row) {
            self::unlink((string)$row['club_id']);
            Log::action('club.drive_unlinked', ['club_id' => $row['club_id'], 'reason' => 'member_left']);
        }
    }

    /** @return array{configured: bool, linked: bool, status: ?string, account: ?string, error: ?string, linked_at: ?string, pending: int, late: int, done: int} */
    public static function state(string $clubId, bool $canManage): array
    {
        $drive  = Db::row('SELECT account_email, status, last_error, linked_at FROM club_drives WHERE club_id=?', [$clubId]);
        $counts = $drive === null ? [] : (Db::row(
            "SELECT COUNT(DISTINCT IF(status='pending', dive_id, NULL)) AS pending,
                    COUNT(DISTINCT IF(status='pending' AND attempts > 2, dive_id, NULL)) AS late,
                    COUNT(DISTINCT IF(status='done', dive_id, NULL)) AS done
               FROM drive_uploads WHERE club_id=?",
            [$clubId]
        ) ?? []);
        return [
            'configured' => DriveSecrets::configured(),
            'linked'     => $drive !== null,
            'status'     => $drive['status'] ?? null,
            // Adresse du compte et détail de l'erreur : responsable seulement.
            'account'    => $canManage ? ($drive['account_email'] ?? null) : null,
            'error'      => $canManage ? ($drive['last_error'] ?? null) : null,
            'linked_at'  => SyncHelpers::toIso($drive['linked_at'] ?? null),
            'pending'    => (int)($counts['pending'] ?? 0),
            'late'       => (int)($counts['late'] ?? 0),
            'done'       => (int)($counts['done'] ?? 0),
        ];
    }

    // ── File d'attente ──────────────────────────────────────────────────────

    /**
     * Met en file les PDF archivés des clubs reliés qui n'ont pas encore de copie,
     * ou dont le contenu a changé (régénération). Relue à chaque passage : une
     * fiche ne peut pas être oubliée, quel que soit le chemin de son archivage.
     */
    private static function enqueueMissing(): void
    {
        $n = Db::q(
            "INSERT INTO drive_uploads (dive_id, club_id, type, sha256)
             SELECT dd.dive_id, dd.club_id, dd.type, dd.sha256
               FROM dive_documents dd
               JOIN dives d ON d.id = dd.dive_id AND d.status='archived' AND d.deleted_at IS NULL
               JOIN club_drives c ON c.club_id = dd.club_id
               LEFT JOIN drive_uploads u ON u.dive_id = dd.dive_id AND u.type = dd.type
              WHERE (u.id IS NULL AND COALESCE(d.drive_link, '')='') OR u.sha256 <> dd.sha256
             ON DUPLICATE KEY UPDATE status='pending', attempts=0, next_attempt_at=NOW(), sha256=VALUES(sha256)"
        )->rowCount();
        if ($n === 0) return;
        Db::q("UPDATE dives SET drive_status='pending', updated_at=updated_at
                WHERE id IN (SELECT dive_id FROM drive_uploads WHERE status='pending')");
    }

    /** Relance immédiate de toute la file du club. */
    public static function retryNow(string $clubId): void
    {
        Db::q("UPDATE drive_uploads SET next_attempt_at=NOW(), attempts=0 WHERE club_id=? AND status='pending'", [$clubId]);
    }

    /**
     * Dépose les documents en attente (bin/drive.php). Un seul passage à la
     * fois ; l'échec d'un club ou d'un document n'arrête pas les autres.
     * @return array{done: int, failed: int}
     */
    public static function process(int $limit = 40): array
    {
        $result = ['done' => 0, 'failed' => 0];
        if ((int)(Db::row('SELECT GET_LOCK(?, 0) AS l', [self::LOCK])['l'] ?? 0) !== 1) return $result;
        try {
            self::enqueueMissing();
            foreach (self::due($limit) as $clubId => $uploads) {
                foreach (self::processClub((string)$clubId, $uploads) as $ok) $result[$ok ? 'done' : 'failed']++;
            }
        } finally {
            Db::q('DO RELEASE_LOCK(?)', [self::LOCK]);
        }
        return $result;
    }

    /** @return array<string, non-empty-list<array>> documents à déposer, par club */
    private static function due(int $limit): array
    {
        $byClub = [];
        $rows = Db::all(
            "SELECT u.id, u.dive_id, u.club_id, u.type, u.attempts, d.site_nom, d.date_plongee
               FROM drive_uploads u
               JOIN club_drives c ON c.club_id = u.club_id AND c.status='linked'
               JOIN dives d ON d.id = u.dive_id
              WHERE u.status='pending' AND u.next_attempt_at <= NOW()
              ORDER BY u.id LIMIT {$limit}"
        );
        foreach ($rows as $row) $byClub[(string)$row['club_id']][] = $row;
        return $byClub;
    }

    /**
     * @param non-empty-list<array> $uploads
     * @return list<bool>
     */
    private static function processClub(string $clubId, array $uploads): array
    {
        try {
            $drive  = Db::row('SELECT token, folder_id FROM club_drives WHERE club_id=?', [$clubId]);
            if ($drive === null) return [];
            $access = GoogleDrive::accessToken(DriveSecrets::decrypt((string)$drive['token'], $clubId));
            $folder = GoogleDrive::ensureFolder($access, self::FOLDER, $drive['folder_id'] ?? null);
            if ($folder !== ($drive['folder_id'] ?? null)) {
                Db::q('UPDATE club_drives SET folder_id=? WHERE club_id=?', [$folder, $clubId]);
            }
        } catch (DriveAccessLost $e) {
            Db::q("UPDATE club_drives SET status='error', last_error=? WHERE club_id=?", [$e->getMessage(), $clubId]);
            Log::action('club.drive_access_lost', ['club_id' => $clubId]);
            return [false];
        } catch (\Throwable $e) {
            foreach ($uploads as $u) self::postpone($u, $e);
            return array_fill(0, count($uploads), false);
        }
        return array_map(static fn(array $u): bool => self::deposit($access, $folder, $u), $uploads);
    }

    private static function deposit(string $access, string $folder, array $upload): bool
    {
        try {
            $doc = DiveArchive::read((string)$upload['dive_id'], (string)$upload['type']);
            if ($doc === null) throw new RuntimeException('PDF absent de l\'archive');
            $file = GoogleDrive::putPdf($access, $folder, $upload['dive_id'] . '-' . $upload['type'], self::filename($upload), $doc['content']);
            Db::q(
                "UPDATE drive_uploads SET status='done', done_at=NOW(), attempts=attempts+1, last_error=NULL,
                        file_id=?, web_link=?, sha256=? WHERE id=?",
                [$file['id'], $file['link'], $doc['row']['sha256'], $upload['id']]
            );
            self::completeDive((string)$upload['dive_id']);
            return true;
        } catch (\Throwable $e) {
            self::postpone($upload, $e);
            return false;
        }
    }

    /** Tous les documents déposés : la plongée porte l'état et le lien de sa fiche. */
    private static function completeDive(string $diveId): void
    {
        Db::q(
            "UPDATE dives SET drive_status='ok', drive_link=COALESCE(
                    (SELECT u.web_link FROM drive_uploads u WHERE u.dive_id=dives.id AND u.type='fiche'), drive_link)
              WHERE id=? AND NOT EXISTS (SELECT 1 FROM drive_uploads p WHERE p.dive_id=dives.id AND p.status='pending')",
            [$diveId]
        );
    }

    private static function postpone(array $upload, \Throwable $e): void
    {
        $message = mb_substr($e->getMessage(), 0, 300);
        Db::q(
            'UPDATE drive_uploads SET attempts=attempts+1, last_error=?, next_attempt_at=DATE_ADD(NOW(), INTERVAL ? SECOND) WHERE id=?',
            [$message, self::retryDelay((int)$upload['attempts']), $upload['id']]
        );
        Log::action('dive.drive_failed', ['dive_id' => $upload['dive_id'], 'type' => $upload['type'], 'attempt' => (int)$upload['attempts'] + 1, 'error' => $message]);
    }

    /** 1 min, 2 min, 4 min… plafonné à 6 h ; jamais d'abandon. */
    public static function retryDelay(int $attempts): int
    {
        return (int)min(self::RETRY_MAX_S, self::RETRY_BASE_S * 2 ** min($attempts, 12));
    }

    /** Date et heure en tête : tri naturel dans Drive (même forme que les copies faites par le navigateur). */
    public static function filename(array $dive): string
    {
        $date = (string)($dive['date_plongee'] ?? '');
        $time = strlen($date) >= 16 && substr($date, 11, 5) !== '00:00' ? '-' . str_replace(':', 'h', substr($date, 11, 5)) : '';
        $site = mb_substr((string)preg_replace('/[^\p{L}\p{N}]+/u', '-', (string)($dive['site_nom'] ?? '')), 0, 30);
        return substr($date, 0, 10) . $time . '-' . self::FILE_LABELS[$dive['type']] . '-' . (trim($site, '-') ?: 'site') . '.pdf';
    }

    // ── Jetons ──────────────────────────────────────────────────────────────

    /**
     * Jetons déchiffrés (à lire AVANT de supprimer les lignes). $where : fragment SQL interne.
     * @return list<string>
     */
    public static function tokens(string $where, array $params): array
    {
        $tokens = [];
        foreach (Db::all("SELECT club_id, token FROM club_drives WHERE {$where}", $params) as $row) {
            try {
                $tokens[] = DriveSecrets::decrypt((string)$row['token'], (string)$row['club_id']);
            } catch (\RuntimeException $e) {
                error_log('[dp-fede] jeton Drive à révoquer : ' . $e->getMessage());
            }
        }
        return $tokens;
    }

    /** @param list<string> $tokens Au mieux : la ligne est déjà supprimée, l'accès n'est plus utilisable d'ici. */
    public static function revoke(array $tokens): void
    {
        foreach ($tokens as $token) {
            try {
                GoogleDrive::revoke($token);
            } catch (\Throwable $e) {
                error_log('[dp-fede] révocation Google : ' . $e->getMessage());
            }
        }
    }
}
