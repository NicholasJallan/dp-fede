<?php
declare(strict_types=1);

/**
 * Journal des plongées (table dive_events), en ajout seul : versions
 * successives du contenu et versions refusées (conflit entre appareils, fiche
 * déjà archivée). Un échec du journal n'empêche jamais un enregistrement.
 */
final class DiveJournal
{
    /** L'auto-save écrit à chaque pause de saisie : une version par minute suffit. */
    private const SAVED_INTERVAL_S = 60;
    /** Versions intermédiaires d'une fiche archivée : gardées 30 jours. */
    public const SAVED_RETENTION_DAYS = 30;

    public static function record(string $kind, array $dive, array $body): void
    {
        try {
            $content = json_encode(DiveSafety::contentOf($body), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            $digest  = sha1($content);
            $device  = DiveSafety::deviceId($body);
            if (self::isRedundant($kind, (string)$dive['id'], $device, $digest)) return;
            Db::q(
                'INSERT INTO dive_events (dive_id, club_id, user_id, device_id, revision, kind, digest, state) VALUES (?,?,?,?,?,?,?,?)',
                [$dive['id'], $dive['club_id'], Log::actor(), $device, (int)$dive['revision'], $kind, $digest, gzencode($content)]
            );
        } catch (\Throwable $e) {
            error_log('[dp-fede] journal des plongées : ' . $e->getMessage());
        }
    }

    private static function isRedundant(string $kind, string $diveId, ?string $device, string $digest): bool
    {
        if ($kind !== 'saved' && $kind !== 'refused') return false;
        $last = Db::row(
            'SELECT kind, digest, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age FROM dive_events
              WHERE dive_id=? AND device_id <=> ? ORDER BY id DESC LIMIT 1',
            [$diveId, $device]
        );
        if ($last === null) return false;
        return $kind === 'saved'
            ? (int)$last['age'] < self::SAVED_INTERVAL_S
            : $last['kind'] === 'refused' && $last['digest'] === $digest;
    }
}
