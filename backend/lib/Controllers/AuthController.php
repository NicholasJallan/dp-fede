<?php
declare(strict_types=1);

/** Session Google et profil de l'utilisateur connecté. */
final class AuthController
{
    /** Échange un jeton d'identité Google contre une session. */
    public static function google(Request $request): void
    {
        $body    = $request->body();
        $idToken = is_string($body['credential'] ?? null) ? trim($body['credential']) : '';
        if (!$idToken) Json::abort(400, 'Jeton manquant');

        $payload = Auth::verifyGoogleToken($idToken);
        if (!$payload) {
            Log::action('auth.refused');
            Json::abort(401, 'Jeton Google invalide ou expiré');
        }

        $user = Auth::upsertUser($payload);
        Auth::createSession((int)$user['id']);
        Csrf::token(); // émet le cookie CSRF

        Log::action('auth.login', ['user_id' => $user['id']]);
        Json::ok(self::payload($user));
    }

    /** Utilisateur courant, null sans session. */
    public static function me(Request $request): void
    {
        $user = Auth::current();
        if (!$user) Json::ok(null);

        Csrf::token();
        Json::ok(self::payload($user));
    }

    /** Ferme la session, même si le cookie CSRF a disparu. */
    public static function logout(Request $request): void
    {
        Log::action('auth.logout', ['user_id' => Auth::current()['id'] ?? null]);
        Auth::destroySession();
        Csrf::clear();
        Json::ok(null);
    }

    /**
     * Modifie son profil (nom, prénom). Les anciens champs club_* modifient le
     * club COURANT : réservé au responsable ; pour un autre rôle, des champs
     * inchangés sont ignorés et une modification est refusée (403).
     */
    public static function updateProfile(Request $request): void
    {
        $body = $request->body();
        $v    = new Validate($body);
        $v->maxLen('nom', 100, 'Nom')
          ->maxLen('prenom', 100, 'Prénom')
          ->abortIfErrors();

        [$clubFields, $errors] = ClubFields::sanitizeClubFields(ClubFields::fieldsFromLegacyBody($body));
        if ($errors) Json::abort(422, implode('; ', $errors));
        $club    = Club::find($request->clubId()) ?? [];
        $changed = ClubFields::changedFields($club, $clubFields);
        if ($changed) {
            Club::requirePermission($request->user, 'club.manage');
            ClubDirectory::updateOrAbort($request->clubId(), $changed);
            Log::action('club.updated', ['club_id' => $request->clubId()]);
        }

        Db::q(
            'UPDATE users SET nom=?, prenom=? WHERE id=?',
            [$v->str('nom', (string)$request->user['nom']), $v->str('prenom', (string)$request->user['prenom']), $request->userId()]
        );

        Json::ok(self::payload(Db::row('SELECT * FROM users WHERE id=?', [$request->userId()])));
    }

    /**
     * Utilisateur et club courant. Les anciens champs users.club_* reflètent le
     * club courant ; ajoute club_id, club_role et club_count.
     *
     * @param array<string,mixed> $user
     * @return array<string,mixed>
     */
    private static function payload(array $user): array
    {
        $ctx    = Club::withContext($user);
        $public = array_diff_key($user, ['google_sub' => true]);
        $club   = Club::find((string)$ctx['club_id']);
        $count  = count(ClubMembers::membershipRoles((int)$user['id']));
        return ClubFields::profileOverlay($public, $club, $ctx['club_role'], $count);
    }
}
