<?php
declare(strict_types=1);

/** Réponse commune : club courant, rôle, droits et volumes. */
final class ClubPayload
{
    /**
     * @param array<string,mixed> $user utilisateur avec club_id et club_role
     * @return array<string,mixed>
     */
    public static function for(array $user): array
    {
        $clubId = (string)$user['club_id'];
        $club   = Club::find($clubId);
        if (!$club) Json::abort(404, 'Club introuvable');
        $count = static function (string $sql) use ($clubId): int {
            return (int)(Db::row($sql, [$clubId])['n'] ?? 0);
        };
        $permissions = [];
        foreach (array_keys(Club::PERMISSIONS) as $action) {
            $permissions[$action] = Club::can($user['club_role'], $action);
        }
        return [
            'club'        => ClubFields::publicClub($club),
            'role'        => $user['club_role'],
            'permissions' => $permissions,
            'counts'      => [
                'members'        => $count('SELECT COUNT(*) AS n FROM club_members WHERE club_id=?'),
                'divers'         => $count('SELECT COUNT(*) AS n FROM divers WHERE club_id=? AND deleted_at IS NULL'),
                'sites'          => $count('SELECT COUNT(*) AS n FROM sites WHERE club_id=? AND deleted_at IS NULL'),
                'dives'          => $count('SELECT COUNT(*) AS n FROM dives WHERE club_id=? AND deleted_at IS NULL'),
                'dives_archived' => $count("SELECT COUNT(*) AS n FROM dives WHERE club_id=? AND deleted_at IS NULL AND status='archived'"),
                // Demandes d'adhésion en attente : visibles du seul responsable.
                'join_requests'  => Club::can($user['club_role'], 'club.manage')
                    ? $count("SELECT COUNT(*) AS n FROM club_join_requests WHERE club_id=? AND status='pending'")
                    : null,
            ],
            'drive'       => ClubDrive::state($clubId, $permissions['club.manage']),
            'clubs_count' => count(ClubMembers::membershipRoles((int)$user['id'])),
        ];
    }
}
