<?php
declare(strict_types=1);

/**
 * Plongée commencée : dès la première mise à l'eau, la fiche de sécurité va
 * jusqu'à l'archivage (A322-72). Miroir client : src/offline/dive-safety.ts.
 */
final class DiveSafety
{
    public const DIVE_STARTED      = 'DIVE_STARTED';
    public const REVISION_CONFLICT = 'REVISION_CONFLICT';
    public const DIVES_IN_PROGRESS = 'DIVES_IN_PROGRESS';

    private const CONTENT_FIELDS = ['answers', 'palanquees', 'render_state'];

    /**
     * Au moins une palanquée est partie. $dive : ligne de la base, ou corps
     * d'une requête ; $renderStateJson : état stocké à part.
     */
    public static function hasStarted(array $dive, ?string $renderStateJson = null): bool
    {
        if (in_array($dive['status'] ?? null, ['in_progress', 'archived'], true) || !empty($dive['started_at'])) return true;
        $state = $renderStateJson !== null ? json_decode($renderStateJson, true) : ($dive['render_state'] ?? null);
        return is_array($state) && !empty($state['heuresDebut']);
    }

    /**
     * Champs de contenu du corps qui diffèrent de la version stockée.
     * @return list<string>
     */
    public static function changedFields(array $body, array $row, ?string $renderStateJson): array
    {
        $stored = [
            'answers'      => $row['answers'] ?? null,
            'palanquees'   => $row['palanquees'] ?? null,
            'render_state' => $renderStateJson,
        ];
        return array_values(array_filter(
            self::CONTENT_FIELDS,
            static fn(string $f): bool => isset($body[$f])
                && self::canonical($body[$f]) !== self::canonical(json_decode((string)$stored[$f], true) ?? [])
        ));
    }

    /**
     * L'écriture effacerait-elle ce qu'un autre appareil a enregistré depuis la
     * version lue par celui-ci ? Un client qui n'envoie pas de révision
     * (ancienne version) n'est jamais refusé.
     */
    public static function isOutdated(array $body, array $row): bool
    {
        $base   = $body['base_revision'] ?? null;
        $device = self::deviceId($body);
        return is_int($base) && $device !== null
            && $base < (int)($row['revision'] ?? 1)
            && ($row['revision_device'] ?? null) !== $device;
    }

    public static function deviceId(array $body): ?string
    {
        $id = $body['device_id'] ?? null;
        return is_string($id) && SyncHelpers::isValidUuid($id) ? strtolower($id) : null;
    }

    /** Contenu envoyé (réponses, palanquées, suivi, statut), pour le journal. */
    public static function contentOf(array $body): array
    {
        return array_intersect_key($body, array_flip([...self::CONTENT_FIELDS, 'status', 'started_at']));
    }

    /**
     * Refuse d'effacer des clubs où des plongeurs sont peut-être encore à l'eau.
     * @param list<string> $clubIds
     */
    public static function assertNoneInProgress(array $clubIds): void
    {
        $n = self::countInProgress($clubIds);
        if ($n === 0) return;
        throw new DiveRefusal(
            409,
            $n > 1
                ? "{$n} plongées sont en cours : terminez-les et archivez leurs fiches de sécurité avant la suppression."
                : 'Une plongée est en cours : terminez-la et archivez sa fiche de sécurité avant la suppression.',
            self::DIVES_IN_PROGRESS
        );
    }

    /** @param list<string> $clubIds */
    public static function countInProgress(array $clubIds): int
    {
        if (!$clubIds) return 0;
        $marks = implode(',', array_fill(0, count($clubIds), '?'));
        $row = Db::row(
            "SELECT COUNT(*) AS n FROM dives WHERE club_id IN ({$marks}) AND status='in_progress' AND deleted_at IS NULL",
            $clubIds
        );
        return (int)($row['n'] ?? 0);
    }

    /** JSON indépendant de l'ordre des clés d'objet (l'ordre des listes compte). */
    private static function canonical(mixed $value): string
    {
        $sort = static function (mixed $v) use (&$sort): mixed {
            if (!is_array($v)) return $v;
            $sorted = array_map($sort, $v);
            if (!array_is_list($sorted)) ksort($sorted);
            return $sorted;
        };
        return (string)json_encode($sort($value), JSON_UNESCAPED_UNICODE);
    }
}
