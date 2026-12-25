<?php
declare(strict_types=1);

/** Membres du club courant et demandes d'adhésion reçues. */
final class ClubMemberController
{
    /** Membres ; l'adresse e-mail n'est visible que du responsable et de l'intéressé. */
    public static function index(Request $request): void
    {
        $canManage = $request->can('club.manage');
        $rows = Db::all(
            "SELECT m.user_id, m.role, m.created_at AS joined_at,
                    u.nom, u.prenom, u.email, u.avatar_url, u.last_seen_at
               FROM club_members m JOIN users u ON u.id = m.user_id
              WHERE m.club_id=?
              ORDER BY FIELD(m.role,'responsable','dp','encadrant','lecture'), u.nom, u.prenom",
            [$request->clubId()]
        );
        $members = array_map(static function (array $r) use ($request, $canManage): array {
            $isMe = (int)$r['user_id'] === $request->userId();
            return [
                'user_id'      => (int)$r['user_id'],
                'role'         => $r['role'],
                'nom'          => $r['nom'],
                'prenom'       => $r['prenom'],
                'email'        => ($canManage || $isMe) ? $r['email'] : null,
                'avatar_url'   => $r['avatar_url'],
                'joined_at'    => SyncHelpers::toIso($r['joined_at']),
                'last_seen_at' => $canManage ? SyncHelpers::toIso($r['last_seen_at']) : null,
                'is_me'        => $isMe,
            ];
        }, $rows);
        Json::ok([
            'members'     => $members,
            'invitations' => $canManage ? ClubInvitation::listForClub($request->clubId()) : [],
        ]);
    }

    public static function changeRole(Request $request): void
    {
        $targetId = (int)$request->param('userId');
        $role     = (string)($request->body()['role'] ?? '');
        if (!Club::isRole($role)) Json::abort(422, 'Rôle invalide (responsable, dp, encadrant, lecture)');
        // Contrôle « dernier responsable » et écriture sous verrou (transaction).
        $violation = ClubMembers::changeMemberRole($request->clubId(), $targetId, $role);
        if ($violation === 'not_member') Json::abort(404, 'Membre introuvable', 'MEMBER_NOT_FOUND');
        if ($violation === 'last_responsable') {
            Json::abort(409, 'Le club doit garder au moins un responsable', 'LAST_RESPONSABLE');
        }
        Log::action('club.member_role', ['club_id' => $request->clubId(), 'target_id' => $targetId, 'role' => $role]);
        Json::ok(['user_id' => $targetId, 'role' => $role]);
    }

    /**
     * Retire un membre (responsable) ou quitte le club (soi-même).
     * Les contributions restent au club.
     */
    public static function remove(Request $request): void
    {
        $targetId = (int)$request->param('userId');
        $isSelf   = $targetId === $request->userId();
        if (!$isSelf) Club::requirePermission($request->user, 'club.manage');
        $violation = ClubMembers::removeMember($request->clubId(), $targetId);
        if ($violation === 'not_member') Json::abort(404, 'Membre introuvable', 'MEMBER_NOT_FOUND');
        if ($violation === 'last_responsable') {
            Json::abort(409, $isSelf
                ? 'Vous êtes le seul responsable : confiez ce rôle à un autre membre ou supprimez le club'
                : 'Le club doit garder au moins un responsable', 'LAST_RESPONSABLE');
        }
        ClubDrive::unlinkUser($targetId, $request->clubId());
        Log::action('club.member_removed', ['club_id' => $request->clubId(), 'target_id' => $targetId, 'self' => $isSelf]);
        Json::ok(['user_id' => $targetId, 'removed' => true]);
    }

    public static function joinRequests(Request $request): void
    {
        Json::ok(['requests' => ClubJoinRequest::listForClub($request->clubId())]);
    }

    public static function refuseJoin(Request $request): void
    {
        $requestId = strtolower($request->param('id'));
        if (!ClubJoinRequest::refuse($request->clubId(), $requestId, $request->userId())) {
            Json::abort(404, 'Demande introuvable ou déjà traitée', 'JOIN_REQUEST_NOT_FOUND');
        }
        Log::action('club.join_refused', ['club_id' => $request->clubId(), 'request_id' => $requestId]);
        Json::ok(['id' => $requestId, 'status' => 'refused']);
    }

    /** Accepte une demande : { role }, « lecture » par défaut. */
    public static function acceptJoin(Request $request): void
    {
        $requestId = strtolower($request->param('id'));
        $role = (string)($request->body()['role'] ?? 'lecture');
        if (!Club::isRole($role)) Json::abort(422, 'Rôle invalide (responsable, dp, encadrant, lecture)');
        $memberId = ClubJoinRequest::accept($request->clubId(), $requestId, $role, $request->userId());
        if ($memberId === null) Json::abort(404, 'Demande introuvable ou déjà traitée', 'JOIN_REQUEST_NOT_FOUND');
        Log::action('club.join_accepted', ['club_id' => $request->clubId(), 'request_id' => $requestId, 'role' => $role]);
        Json::ok([
            'id'      => $requestId,
            'status'  => 'accepted',
            'user_id' => $memberId,
            'role'    => ClubMembers::memberRole($request->clubId(), $memberId) ?? $role,
        ]);
    }
}
