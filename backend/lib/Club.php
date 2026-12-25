<?php
declare(strict_types=1);

/**
 * Socle « club » : club courant d'un utilisateur, rôle, contrôle d'accès.
 *
 * Toutes les données métier (divers, sites, dives) sont rattachées à un club
 * (club_id) ; user_id ne désigne plus que l'auteur. Un utilisateur peut être
 * membre de plusieurs clubs ; le club « courant » est users.current_club_id,
 * surchargeable requête par requête par l'en-tête X-DP-Club (utile à l'outbox
 * hors-ligne : une écriture mise en file pour le club A ne doit pas atterrir
 * dans le club B après un changement de club courant).
 *
 * Champs d'un club : ClubFields ; membres : ClubMembers ; création et
 * suppression : ClubLifecycle.
 */
final class Club
{
    public const ROLES = ['responsable', 'dp', 'encadrant', 'lecture'];
    private const ALL = ['responsable', 'dp', 'encadrant', 'lecture'];

    /**
     * Matrice des permissions (action → rôles autorisés).
     * Cf. docs/api-club.md pour la description fonctionnelle.
     */
    public const PERMISSIONS = [
        'club.read'          => self::ALL,
        'club.manage'        => ['responsable'],          // infos club, membres, invitations, suppression
        'members.read'       => self::ALL,
        'divers.read'        => self::ALL,
        'divers.write'       => ['responsable', 'dp'],
        'divers.import'      => ['responsable', 'dp'],
        'sites.read'         => self::ALL,
        'sites.write'        => ['responsable', 'dp'],
        'dives.read'         => self::ALL,
        'dives.write'        => ['responsable', 'dp'],
        'documents.read'     => self::ALL,
        'documents.generate' => ['responsable', 'dp'],
        'alerts.read'        => ['responsable', 'dp', 'encadrant'],
        'stats.read'         => self::ALL,
    ];

    public static function isRole(?string $role): bool
    {
        return $role !== null && in_array($role, self::ROLES, true);
    }

    /** Vrai si le rôle autorise l'action (action inconnue → refus). */
    public static function can(?string $role, string $action): bool
    {
        $allowed = self::PERMISSIONS[$action] ?? null;
        return $allowed !== null && $role !== null && in_array($role, $allowed, true);
    }

    /**
     * Ajoute club_id et club_role à l'utilisateur authentifié.
     * Crée un club personnel si l'utilisateur n'appartient à aucun club.
     */
    public static function withContext(array $user): array
    {
        [$clubId, $role] = self::context($user);
        $user['club_id']   = $clubId;
        $user['club_role'] = $role;
        return $user;
    }

    /** @return array{0:string,1:string} [club_id, rôle] */
    public static function context(array $user): array
    {
        $uid         = (int)$user['id'];
        $memberships = ClubMembers::membershipRoles($uid);

        $requested = self::requestedClubId();
        if ($requested !== null) {
            if (!isset($memberships[$requested])) {
                Json::abort(403, 'Vous n\'êtes pas membre de ce club', 'CLUB_NOT_MEMBER');
            }
            return [$requested, $memberships[$requested]];
        }

        $current = (string)($user['current_club_id'] ?? '');
        if ($current !== '' && isset($memberships[$current])) {
            return [$current, $memberships[$current]];
        }
        if ($memberships) {
            $first = (string)array_key_first($memberships);
            Db::q('UPDATE users SET current_club_id=? WHERE id=?', [$first, $uid]);
            return [$first, $memberships[$first]];
        }
        return [ClubLifecycle::createPersonalClub($user), 'responsable'];
    }

    /** En-tête X-DP-Club (UUID) ou null. Un en-tête mal formé est refusé. */
    private static function requestedClubId(): ?string
    {
        $raw = trim((string)($_SERVER['HTTP_X_DP_CLUB'] ?? ''));
        if ($raw === '') return null;
        if (!SyncHelpers::isValidUuid($raw)) Json::abort(400, 'En-tête X-DP-Club invalide');
        return strtolower($raw);
    }

    /**
     * Abandonne la requête (403) si le rôle n'autorise pas l'action.
     * $user doit provenir de Auth::require() (club_role renseigné).
     */
    public static function requirePermission(array $user, string $action): void
    {
        if (!self::can($user['club_role'] ?? null, $action)) {
            Json::abort(403, 'Action non autorisée pour votre rôle dans le club', 'CLUB_ROLE_FORBIDDEN');
        }
    }

    public static function find(string $clubId): ?array
    {
        return Db::row('SELECT * FROM clubs WHERE id=? AND deleted_at IS NULL', [$clubId]);
    }
}
