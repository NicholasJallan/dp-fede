<?php
declare(strict_types=1);

/** Plongées telles que renvoyées par l'API : liste résumée et détail. */
final class DiveView
{
    private const DATES = ['date_plongee', 'planned_at', 'started_at', 'closed_at'];

    /**
     * @param string       $since    curseur ISO8601 ('' : liste normale). Avec un curseur, les
     *                               plongées supprimées sont incluses pour être propagées.
     * @param list<string> $statuses filtre ; vide : tous
     * @return list<array<string,mixed>>
     */
    public static function listForClub(string $clubId, string $since, array $statuses): array
    {
        $where  = ['d.club_id=?'];
        $params = [$clubId];
        if ($since !== '') {
            $where[]  = 'd.updated_at >= ?';
            $params[] = SyncHelpers::parseSinceParam($since);
        } else {
            $where[] = 'd.deleted_at IS NULL';
        }
        $statuses = array_values(array_filter($statuses, static fn (string $s): bool => DiveStatus::tryFrom($s) !== null));
        if ($statuses) {
            $where[] = 'd.status IN (' . implode(',', array_fill(0, count($statuses), '?')) . ')';
            $params  = [...$params, ...$statuses];
        }
        $rows = Db::all(
            'SELECT d.id, d.client_uuid, d.status, d.site_nom, d.date_plongee,
                    d.dp_nom, d.dp_qual, d.activite, d.drive_link,
                    d.planned_at, d.started_at, d.closed_at,
                    d.palanquees, d.deleted_at, d.updated_at, d.created_at,
                    d.user_id, u.prenom AS auteur_prenom, u.nom AS auteur_nom,
                    d.documents_status, d.drive_status
               FROM dives d
               LEFT JOIN users u ON u.id = d.user_id
              WHERE ' . implode(' AND ', $where) . '
              ORDER BY d.date_plongee DESC, d.created_at DESC',
            $params
        );
        return array_map(self::summary(...), $rows);
    }

    /**
     * @param array<string,mixed> $row
     * @return array<string,mixed>
     */
    public static function summary(array $row): array
    {
        $pals = self::decoded($row['palanquees'] ?? null);
        unset($row['palanquees']);
        return array_merge(self::withDates($row), [
            'nb_palanquees' => count($pals),
            'nb_plongeurs'  => array_sum(array_map(static fn (mixed $p): int => count($p['membres'] ?? []), $pals)),
            'deleted'       => !empty($row['deleted_at']),
        ]);
    }

    /**
     * @param array<string,mixed> $row ligne de DivePdf::loadForClub
     * @param list<array<string,mixed>> $documents
     * @return array<string,mixed>
     */
    public static function detail(array $row, array $documents): array
    {
        unset($row['revision_device']);
        return array_merge(self::withDates($row), [
            'documents'    => $documents,
            'answers'      => self::decoded($row['answers'] ?? null),
            'palanquees'   => self::decoded($row['palanquees'] ?? null),
            'render_state' => self::decoded($row['render_state'] ?? null),
            'ecarts'       => self::decoded($row['ecarts'] ?? null),
            'revision'     => (int)$row['revision'],
        ]);
    }

    /**
     * @param array<string,mixed> $row
     * @return array<string,mixed>
     */
    private static function withDates(array $row): array
    {
        foreach (self::DATES as $column) $row[$column] = DiveDates::fromMysql($row[$column] ?? null);
        return $row;
    }

    /** @return array<mixed> */
    private static function decoded(?string $json): array
    {
        $value = json_decode($json ?? '[]', true);
        return is_array($value) ? $value : [];
    }
}
