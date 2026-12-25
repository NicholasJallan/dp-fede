<?php
declare(strict_types=1);

/** Club courant : informations, suppression, changement de club, alertes et statistiques. */
final class ClubController
{
    public static function show(Request $request): void
    {
        Json::ok(ClubPayload::for($request->user));
    }

    public static function update(Request $request): void
    {
        [$fields, $errors] = ClubFields::sanitizeClubFields($request->body());
        if ($errors) Json::abort(422, implode('; ', $errors));
        if (!$fields) Json::abort(422, 'Aucun champ à mettre à jour');
        ClubDirectory::updateOrAbort($request->clubId(), $fields);
        Log::action('club.updated', ['club_id' => $request->clubId(), 'fields' => array_keys($fields)]);
        Json::ok(ClubPayload::for($request->user));
    }

    /**
     * Suppression. Corps : { "confirm": "SUPPRIMER" }. Les fiches archivées de
     * moins d'un an sont conservées (A322-72) puis purgées par bin/purge.php.
     */
    public static function delete(Request $request): void
    {
        if (($request->body()['confirm'] ?? null) !== Account::DELETE_CONFIRMATION) {
            Json::abort(422, 'Confirmation requise : envoyer { "confirm": "' . Account::DELETE_CONFIRMATION . '" }');
        }
        $clubId = $request->clubId();
        $result = ClubRetention::retire($clubId);
        $kept   = $result['retained'];
        Log::action('club.deleted', ['club_id' => $clubId, 'rows' => $result['counts'], 'retained' => $kept]);
        Json::ok([
            'deleted'  => true,
            'club_id'  => $clubId,
            'retained' => ['fiches' => $kept['count'], 'until' => $kept['until']],
            'message'  => ClubRetention::message($kept['count'], $kept['until']),
        ]);
    }

    public static function memberships(Request $request): void
    {
        Json::ok([
            'current_club_id' => $request->clubId(),
            'clubs'           => ClubMembers::memberships($request->userId(), $request->clubId()),
        ]);
    }

    /** Change le club courant : { club_id }. */
    public static function switch(Request $request): void
    {
        $clubId = strtolower(trim((string)($request->body()['club_id'] ?? '')));
        if (!SyncHelpers::isValidUuid($clubId)) Json::abort(422, 'club_id invalide');
        $role = ClubMembers::memberRole($clubId, $request->userId());
        if ($role === null) Json::abort(403, 'Vous n\'êtes pas membre de ce club');
        Db::q('UPDATE users SET current_club_id=? WHERE id=?', [$clubId, $request->userId()]);
        Log::action('club.switched', ['club_id' => $clubId]);
        Json::ok(ClubPayload::for(['current_club_id' => $clubId] + $request->user + ['club_id' => $clubId, 'club_role' => $role]));
    }

    /** Certificats médicaux, licences, autorisations parentales : ?days=30. */
    public static function alerts(Request $request): void
    {
        $days = (int)($request->query('days') ?? ClubAlerts::DEFAULT_DAYS);
        if ($days < 1 || $days > ClubAlerts::MAX_DAYS) Json::abort(422, 'days doit être compris entre 1 et ' . ClubAlerts::MAX_DAYS);
        Json::ok(ClubAlerts::fetchForClub($request->clubId(), $days));
    }

    /** ?from=AAAA-MM-JJ&to=AAAA-MM-JJ[&format=csv] */
    public static function stats(Request $request): void
    {
        // Calcul coûteux (rattrapage des participants, agrégation) : borné par compte.
        RateLimit::hitOrAbort('stats', 30, 600, 'Trop de demandes de statistiques. Réessayez dans quelques minutes.', 'u' . $request->userId());
        $range = ClubStats::parseRange($request->query('from'), $request->query('to'), new DateTimeImmutable('today'));
        if (is_string($range)) Json::abort(422, $range);
        $stats = ClubStats::fetch($request->clubId(), $range[0], $range[1]);
        if ($request->query('format') === 'csv') {
            $csv = ClubStats::toCsv($stats);
            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="statistiques-' . $range[0] . '-' . $range[1] . '.csv"');
            header('Content-Length: ' . strlen($csv));
            header('Cache-Control: no-store');
            echo $csv;
            exit;
        }
        Json::ok($stats);
    }
}
