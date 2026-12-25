<?php
declare(strict_types=1);

/**
 * Annuaire des clubs, création, demandes d'adhésion côté demandeur.
 * Pas de club courant requis : le demandeur n'est pas encore membre du club visé.
 */
final class ClubDirectoryController
{
    /** Clubs nommés et actifs : ?q=… */
    public static function search(Request $request): void
    {
        Json::ok(['clubs' => ClubDirectory::search($request->userId(), ($request->query('q') ?? ''))]);
    }

    /** Crée un club : le créateur en devient responsable et l'a pour club courant. */
    public static function create(Request $request): void
    {
        RateLimit::hitOrAbort('club_create', 5, 3600, 'Trop de clubs créés. Réessayez dans une heure.', 'u' . $request->userId());
        [$fields, $errors] = ClubFields::sanitizeNewClub($request->body());
        if ($errors) Json::abort(422, implode('; ', $errors));
        $conflict = ClubDirectory::identityConflict($fields);
        if ($conflict) Json::abort(409, $conflict['message'], $conflict['code']);
        try {
            $clubId = ClubDirectory::create($request->userId(), $fields);
        } catch (PDOException $e) {
            $conflict = ClubFields::identityConflictFromException($e);
            if (!$conflict) throw $e;
            Json::abort(409, $conflict['message'], $conflict['code']);
        }
        $removed = ClubLifecycle::removeEmptyPersonalClubs($request->userId(), $clubId, true);
        Log::action('club.created', ['club_id' => $clubId, 'personal' => false]);
        Json::ok(ClubPayload::for(['current_club_id' => $clubId] + $request->user + ['club_id' => $clubId, 'club_role' => 'responsable']) + [
            'removed_empty_clubs' => $removed,
        ], 201);
    }

    public static function myRequests(Request $request): void
    {
        Json::ok(['requests' => ClubJoinRequest::listForUser($request->userId())]);
    }

    public static function cancelRequest(Request $request): void
    {
        if (!ClubJoinRequest::cancel($request->userId(), strtolower($request->param('id')))) {
            Json::abort(404, 'Demande introuvable ou déjà traitée', 'JOIN_REQUEST_NOT_FOUND');
        }
        Log::action('club.join_cancelled', ['request_id' => $request->param('id')]);
        Json::ok(['id' => strtolower($request->param('id')), 'status' => 'cancelled']);
    }

    /** Demande à rejoindre un club : { message? }. */
    public static function requestJoin(Request $request): void
    {
        $clubId = strtolower($request->param('id'));
        RateLimit::hitOrAbort('club_join', 20, 3600, 'Trop de demandes d\'adhésion. Réessayez dans une heure.', 'u' . $request->userId());
        [$message, $err] = ClubJoinRequest::sanitizeMessage($request->body()['message'] ?? null);
        if ($err !== null) Json::abort(422, $err);
        $club = ClubJoinRequest::joinableClub($clubId);
        if (!$club) Json::abort(404, 'Club introuvable', 'CLUB_NOT_FOUND');
        if (ClubMembers::memberRole($clubId, $request->userId()) !== null) {
            Json::abort(409, 'Vous êtes déjà membre de ce club', 'ALREADY_MEMBER');
        }
        if (ClubJoinRequest::pendingCountForUser($request->userId()) >= ClubJoinRequest::MAX_PENDING_PER_USER) {
            Json::abort(429, 'Trop de demandes en attente : retirez-en avant d\'en envoyer de nouvelles');
        }
        if (ClubJoinRequest::pendingCountForClub($clubId) >= ClubJoinRequest::MAX_PENDING_PER_CLUB) {
            Json::abort(429, 'Ce club a trop de demandes en attente : contactez directement son responsable');
        }
        $request = ClubJoinRequest::create($clubId, $request->userId(), $message);
        if ($request === null) {
            Json::abort(409, 'Une demande est déjà en attente pour ce club', 'JOIN_REQUEST_PENDING');
        }
        Log::action('club.join_requested', ['club_id' => $clubId, 'request_id' => $request['id']]);
        Json::ok(ClubJoinRequest::publicForUser($request), 201);
    }
}
