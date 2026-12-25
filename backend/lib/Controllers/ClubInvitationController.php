<?php
declare(strict_types=1);

/** Invitations : lien à usage unique, valable 7 jours. */
final class ClubInvitationController
{
    public static function index(Request $request): void
    {
        Json::ok(ClubInvitation::listForClub($request->clubId()));
    }

    /** Crée une invitation { email, role }. Le jeton n'est renvoyé qu'ici, une seule fois. */
    public static function create(Request $request): void
    {
        $body  = $request->body();
        $email = ClubInvitation::normalizeEmail((string)($body['email'] ?? ''));
        $role  = (string)($body['role'] ?? 'dp');
        if (!ClubInvitation::isValidEmail($email)) Json::abort(422, 'Adresse e-mail invalide');
        if (!Club::isRole($role)) Json::abort(422, 'Rôle invalide (responsable, dp, encadrant, lecture)');
        $already = Db::row(
            'SELECT 1 FROM club_members m JOIN users u ON u.id = m.user_id WHERE m.club_id=? AND LOWER(u.email)=?',
            [$request->clubId(), $email]
        );
        if ($already) Json::abort(409, 'Cette personne est déjà membre du club', 'ALREADY_MEMBER');
        if (ClubInvitation::pendingCount($request->clubId()) >= ClubInvitation::MAX_PENDING) {
            Json::abort(429, 'Trop d\'invitations en attente : annulez-en avant d\'en créer de nouvelles');
        }
        $created = ClubInvitation::create($request->clubId(), $email, $role, $request->userId());
        Log::action('club.invitation_created', ['club_id' => $request->clubId(), 'invitation_id' => $created['invitation']['id'] ?? null, 'role' => $role]);
        Json::ok(ClubInvitation::publicInvitation($created['invitation'], new DateTimeImmutable('now')) + [
            'token' => $created['token'],
            'url'   => ClubInvitation::link((string)(Config::get('app')['domain'] ?? ''), $created['token']),
        ], 201);
    }

    public static function revoke(Request $request): void
    {
        $id = $request->param('id');
        if (!ClubInvitation::revoke($request->clubId(), $id)) Json::abort(404, 'Invitation introuvable ou déjà utilisée');
        Log::action('club.invitation_revoked', ['club_id' => $request->clubId(), 'invitation_id' => $id]);
        Json::ok(['id' => $id, 'revoked' => true]);
    }

    /** Aperçu avant acceptation : { token }. */
    public static function preview(Request $request): void
    {
        $inv = self::invitationFromToken($request);
        $now = new DateTimeImmutable('now');
        Json::ok([
            'club_id'      => $inv['club_id'],
            'club_nom'     => $inv['club_nom'],
            'role'         => $inv['role'],
            'email'        => $inv['email'],
            'status'       => ClubInvitation::status($inv, $now),
            'expires_at'   => SyncHelpers::toIso($inv['expires_at']),
            'email_matches'=> ClubInvitation::normalizeEmail((string)$inv['email'])
                              === ClubInvitation::normalizeEmail((string)$request->user['email']),
            'already_member' => ClubMembers::memberRole((string)$inv['club_id'], $request->userId()) !== null,
        ]);
    }

    /** Rejoint le club : { token }. */
    public static function accept(Request $request): void
    {
        $inv = self::invitationFromToken($request);
        $now = new DateTimeImmutable('now');
        $err = ClubInvitation::acceptError($inv, (string)$request->user['email'], $now);
        if ($err !== null) Json::abort($err[0], $err[1]);
        if (!ClubInvitation::accept($inv, $request->userId())) {
            Json::abort(410, 'Cette invitation vient d\'être utilisée ou a expiré');
        }
        $removed = ClubLifecycle::removeEmptyPersonalClubs($request->userId(), (string)$inv['club_id']);
        Log::action('club.invitation_accepted', ['club_id' => $inv['club_id'], 'invitation_id' => $inv['id']]);
        $role = ClubMembers::memberRole((string)$inv['club_id'], $request->userId()) ?? $inv['role'];
        Json::ok(ClubPayload::for(['current_club_id' => $inv['club_id']] + $request->user + ['club_id' => $inv['club_id'], 'club_role' => $role]) + [
            'removed_empty_clubs' => $removed,
        ]);
    }

    /** @return array<string,mixed> invitation du jeton reçu ; essais limités par compte */
    private static function invitationFromToken(Request $request): array
    {
        RateLimit::hitOrAbort('invite', 20, 900, 'Trop de tentatives. Réessayez dans 15 minutes.', 'u' . $request->userId());
        $token = strtolower(trim((string)($request->body()['token'] ?? '')));
        $inv   = ClubInvitation::findByToken($token);
        if (!$inv) Json::abort(404, 'Invitation introuvable');
        return $inv;
    }
}
