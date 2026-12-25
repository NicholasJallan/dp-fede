<?php
declare(strict_types=1);

/**
 * Gestion des comptes : réservée au super-administrateur (Access::SuperAdmin).
 * Un compte simplement promu role='admin' en base n'y a pas accès.
 */
final class UserController
{
    public static function index(Request $request): void
    {
        // club_* : club courant de l'utilisateur (repli : anciennes colonnes users.club_*).
        $rows = Db::all(
            'SELECT u.id, u.email, u.nom, u.prenom, u.role,
                    COALESCE(c.nom, u.club_nom) AS club_nom,
                    COALESCE(c.numero_ffessm, u.club_numero) AS club_numero,
                    COALESCE(c.siret, u.club_siret) AS club_siret,
                    u.current_club_id AS club_id,
                    (SELECT COUNT(*) FROM club_members m WHERE m.user_id = u.id) AS club_count,
                    u.created_at, u.last_login
               FROM users u
               LEFT JOIN clubs c ON c.id = u.current_club_id
              ORDER BY u.created_at'
        );
        Json::ok($rows);
    }

    /** Volumes par utilisateur (lignes dont il est l'auteur). */
    public static function stats(Request $request): void
    {
        $rows = Db::all('
            SELECT
              u.id, u.email, u.nom, u.prenom, COALESCE(c.nom, u.club_nom) AS club_nom, u.role,
              u.created_at, u.last_login,
              (SELECT COUNT(*) FROM divers d WHERE d.user_id=u.id AND d.deleted_at IS NULL) AS nb_divers,
              (SELECT COUNT(*) FROM sites  s WHERE s.user_id=u.id AND s.deleted_at IS NULL) AS nb_sites,
              (SELECT COUNT(*) FROM dives  v WHERE v.user_id=u.id AND v.deleted_at IS NULL) AS nb_fiches
            FROM users u
            LEFT JOIN clubs c ON c.id = u.current_club_id
            ORDER BY u.created_at DESC
        ');
        Json::ok($rows);
    }

    public static function changeRole(Request $request): void
    {
        $targetId = (int)$request->param('id');
        if ($targetId === $request->userId()) Json::abort(400, 'Impossible de modifier votre propre rôle');

        $body = $request->body();
        $role = $body['role'] ?? '';
        if (!in_array($role, ['admin','user'], true)) Json::abort(422, 'Rôle invalide');

        $target = Db::row("SELECT id,email FROM users WHERE id=?", [$targetId]);
        if (!$target) Json::abort(404, 'Utilisateur introuvable');

        Db::q('UPDATE users SET role=? WHERE id=?', [$role, $targetId]);
        Log::action('user.role_changed', ['target_id' => $targetId, 'target_email' => $target['email'] ?? null, 'new_role' => $role]);
        Json::ok(null);
    }

    public static function delete(Request $request): void
    {
        $targetId = (int)$request->param('id');
        if ($targetId === $request->userId()) Json::abort(400, 'Impossible de supprimer votre propre compte');

        $target = Db::row("SELECT id,email FROM users WHERE id=?", [$targetId]);
        if (!$target) Json::abort(404, 'Utilisateur introuvable');
        // Garde-fou anti-suppression du super-admin par lui-même (déjà bloqué
        // par le test id-self ci-dessus, mais on double pour la postérité).
        if (($target['email'] ?? '') === Auth::SUPER_ADMIN_EMAIL) {
            Json::abort(400, 'Impossible de supprimer le super-administrateur');
        }

        // Seul responsable d'un club partagé : transférer d'abord la responsabilité.
        $blockers = Account::clubBlockers($targetId);
        if ($blockers) Json::abort(409, Account::clubBlockerMessage($blockers), 'LAST_RESPONSABLE');

        // Suppression explicite : clubs dont il est le seul membre (avec toutes
        // leurs données), sessions, adhésions ; ses contributions aux clubs
        // partagés restent au club (auteur anonymisé).
        $result = Account::deleteUserData($targetId);
        Log::action('user.deleted', ['target_id' => $targetId, 'rows' => $result['counts'], 'retained' => $result['retained']]);
        Json::ok([
            'retained' => $result['retained'],
            'message'  => ClubRetention::message($result['retained']['fiches'], $result['retained']['until']),
        ]);
    }
}
