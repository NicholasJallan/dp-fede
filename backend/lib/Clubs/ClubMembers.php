<?php
declare(strict_types=1);

/** Membres d'un club : rôles, changement de rôle, départ, dernier responsable. */
final class ClubMembers
{
    /** @return array<string,string> club_id → rôle, du plus ancien au plus récent */
    public static function membershipRoles(int $userId): array
    {
        $rows = Db::all(
            'SELECT m.club_id, m.role FROM club_members m
               JOIN clubs c ON c.id = m.club_id AND c.deleted_at IS NULL
              WHERE m.user_id=? ORDER BY m.created_at, m.club_id',
            [$userId]
        );
        $out = [];
        foreach ($rows as $r) $out[(string)$r['club_id']] = (string)$r['role'];
        return $out;
    }

    /** Clubs de l'utilisateur, avec son rôle et l'indicateur « courant ». */
    public static function memberships(int $userId, ?string $currentClubId): array
    {
        $rows = Db::all(
            'SELECT c.id AS club_id, c.nom, c.numero_ffessm, m.role, m.created_at AS joined_at,
                    (SELECT COUNT(*) FROM club_members m2 WHERE m2.club_id = c.id) AS members_count
               FROM club_members m
               JOIN clubs c ON c.id = m.club_id AND c.deleted_at IS NULL
              WHERE m.user_id=?
              ORDER BY m.created_at, c.id',
            [$userId]
        );
        return array_map(static function (array $r) use ($currentClubId): array {
            $r['members_count'] = (int)$r['members_count'];
            $r['joined_at']     = SyncHelpers::toIso($r['joined_at'] ?? null);
            $r['current']       = $currentClubId !== null && $r['club_id'] === $currentClubId;
            return $r;
        }, $rows);
    }

    public static function memberRole(string $clubId, int $userId): ?string
    {
        $r = Db::row(
            'SELECT m.role FROM club_members m JOIN clubs c ON c.id = m.club_id AND c.deleted_at IS NULL
              WHERE m.club_id=? AND m.user_id=?',
            [$clubId, $userId]
        );
        return $r ? (string)$r['role'] : null;
    }

    /**
     * Le club garde toujours au moins un responsable (pur, testé).
     * $newRole null = retrait du membre.
     *
     * @param list<array{user_id: int|string, role: string}> $members
     * @return 'not_member'|'last_responsable'|null
     */
    public static function lastResponsableViolation(array $members, int $targetId, ?string $newRole): ?string
    {
        $current = null;
        $responsables = 0;
        foreach ($members as $m) {
            if ($m['role'] === 'responsable') $responsables++;
            if ((int)$m['user_id'] === $targetId) $current = (string)$m['role'];
        }
        if ($current === null) return 'not_member';
        if ($current === 'responsable' && $newRole !== 'responsable' && $responsables <= 1) return 'last_responsable';
        return null;
    }

    /**
     * Change le rôle d'un membre. Les adhésions du club sont verrouillées
     * (SELECT … FOR UPDATE) le temps du contrôle « dernier responsable » et
     * de l'écriture : deux rétrogradations simultanées ne peuvent pas
     * laisser le club sans responsable.
     *
     * @return 'not_member'|'last_responsable'|null null = effectué
     */
    public static function changeMemberRole(string $clubId, int $targetId, string $role): ?string
    {
        return Db::transaction(static function (PDO $pdo) use ($clubId, $targetId, $role): ?string {
            $violation = self::lastResponsableViolation(self::lockMembers($pdo, $clubId), $targetId, $role);
            if ($violation !== null) return $violation;
            $pdo->prepare('UPDATE club_members SET role=? WHERE club_id=? AND user_id=?')->execute([$role, $clubId, $targetId]);
            return null;
        });
    }

    /**
     * Retire un membre (ou le membre lui-même quitte le club), même
     * verrouillage que changeMemberRole.
     *
     * @return 'not_member'|'last_responsable'|null null = effectué
     */
    public static function removeMember(string $clubId, int $targetId): ?string
    {
        return Db::transaction(static function (PDO $pdo) use ($clubId, $targetId): ?string {
            $violation = self::lastResponsableViolation(self::lockMembers($pdo, $clubId), $targetId, null);
            if ($violation !== null) return $violation;
            $pdo->prepare('DELETE FROM club_members WHERE club_id=? AND user_id=?')->execute([$clubId, $targetId]);
            $pdo->prepare('UPDATE users SET current_club_id=NULL WHERE id=? AND current_club_id=?')->execute([$targetId, $clubId]);
            return null;
        });
    }

    /** Adhésions du club, verrouillées jusqu'à la fin de la transaction. */
    private static function lockMembers(PDO $pdo, string $clubId): array
    {
        $st = $pdo->prepare('SELECT user_id, role FROM club_members WHERE club_id=? FOR UPDATE');
        $st->execute([$clubId]);
        return $st->fetchAll(PDO::FETCH_ASSOC);
    }
}
