<?php
declare(strict_types=1);

/** Création, modification et suppression d'un club et de ses données. */
final class ClubLifecycle
{
    /**
     * Crée le club personnel d'un utilisateur sans club (nouveau compte, ou
     * compte retiré de tous ses clubs). Reprend les anciens champs users.club_*
     * SAUF le nom, le numéro de club et le SIRET : uniques depuis la migration
     * 014, ils désignent le vrai club, que l'utilisateur rejoint ou crée depuis
     * l'annuaire (un INSERT IGNORE les heurtant serait ignoré, et l'INSERT de
     * repli échouerait à chaque requête). Le club personnel reste sans nom.
     * Robuste aux requêtes concurrentes grâce à UNIQUE(auto_created_for).
     */
    public static function createPersonalClub(array $user): string
    {
        $uid = (int)$user['id'];
        $id  = Db::uuid();
        $st  = Db::q(
            'INSERT IGNORE INTO clubs
               (id, nom, numero_ffessm, siret, structure_type,
                president_prenom, president_nom, president_tel, urgence_defaut, auto_created_for)
             VALUES (?,?,?,?,?,?,?,?,?,?)',
            self::personalClubParams($id, $user, $uid)
        );

        if ($st->rowCount() === 0) {
            // Requête concurrente qui a déjà inscrit l'utilisateur quelque part.
            $roles = ClubMembers::membershipRoles($uid);
            if ($roles) return (string)array_key_first($roles);
            // Un club personnel existe déjà pour ce compte.
            $existing = Db::row(
                'SELECT c.id,
                        (SELECT COUNT(*) FROM club_members m WHERE m.club_id = c.id) AS n
                   FROM clubs c WHERE c.auto_created_for=?',
                [$uid]
            );
            if ($existing && (int)$existing['n'] === 0) {
                // Requête concurrente qui n'a pas encore inscrit le membre.
                $id = (string)$existing['id'];
            } else {
                // Le compte a été retiré de son ancien club personnel (désormais
                // partagé) : nouveau club, sans marqueur.
                $id = Db::uuid();
                Db::q(
                    'INSERT INTO clubs
                       (id, nom, numero_ffessm, siret, structure_type,
                        president_prenom, president_nom, president_tel, urgence_defaut, auto_created_for)
                     VALUES (?,?,?,?,?,?,?,?,?,?)',
                    self::personalClubParams($id, $user, null)
                );
            }
        }

        Db::q(
            "INSERT IGNORE INTO club_members (club_id, user_id, role) VALUES (?,?,'responsable')",
            [$id, $uid]
        );
        Db::q('UPDATE users SET current_club_id=? WHERE id=?', [$id, $uid]);
        Log::action('club.created', ['club_id' => $id, 'personal' => true]);
        return $id;
    }

    private static function personalClubParams(string $id, array $user, ?int $autoFor): array
    {
        return [
            $id,
            '',
            '',
            '',
            $user['structure_type'] ?? null,
            $user['president_prenom'] ?? null,
            $user['president_nom'] ?? null,
            $user['president_tel'] ?? null,
            $user['urgence_defaut'] ?? null,
            $autoFor,
        ];
    }

    /** Met à jour les informations du club (champs déjà validés). */
    public static function update(string $clubId, array $fields): void
    {
        if (!$fields) return;
        $sets   = [];
        $params = [];
        foreach ($fields as $col => $v) {
            if (!array_key_exists($col, ClubFields::EDITABLE_FIELDS)) continue; // liste blanche
            $sets[]   = "{$col}=?";
            $params[] = $v;
        }
        if (!$sets) return;
        $params[] = $clubId;
        Db::q('UPDATE clubs SET ' . implode(', ', $sets) . ' WHERE id=?', $params);
    }

    /** Vrai si le club n'a aucune donnée (même supprimée logiquement). */
    public static function isEmpty(string $clubId): bool
    {
        foreach (['divers', 'sites', 'dives'] as $table) {
            if (Db::row("SELECT 1 FROM {$table} WHERE club_id=? LIMIT 1", [$clubId])) return false;
        }
        return true;
    }

    /**
     * Supprime les lignes d'un club SANS gérer la transaction (à appeler dans
     * Db::transaction) ; les fichiers PDF sont supprimés par l'appelant après
     * validation (cf. deleteClub, Account::deleteUserData).
     *
     * @return array<string,int>
     */
    public static function deleteClubRows(PDO $pdo, string $clubId): array
    {
        $run = static function (string $sql) use ($pdo, $clubId): int {
            $st = $pdo->prepare($sql);
            $st->execute([$clubId]);
            return $st->rowCount();
        };
        return [
            'dive_participants'  => $run('DELETE FROM dive_participants WHERE club_id=?'),
            'dive_documents'     => $run('DELETE FROM dive_documents WHERE club_id=?'),
            'dive_runtime_state' => $run('DELETE FROM dive_runtime_state WHERE dive_id IN (SELECT id FROM dives WHERE club_id=?)'),
            'drive_uploads'      => $run('DELETE FROM drive_uploads WHERE club_id=?'),
            'club_drives'        => $run('DELETE FROM club_drives WHERE club_id=?'),
            'dive_events'        => $run('DELETE FROM dive_events WHERE dive_id IN (SELECT id FROM dives WHERE club_id=?)'),
            'dives'              => $run('DELETE FROM dives WHERE club_id=?'),
            'divers'             => $run('DELETE FROM divers WHERE club_id=?'),
            'sites'              => $run('DELETE FROM sites WHERE club_id=?'),
            'club_invitations'   => $run('DELETE FROM club_invitations WHERE club_id=?'),
            'club_join_requests' => $run('DELETE FROM club_join_requests WHERE club_id=?'),
            'users_current'      => $run('UPDATE users SET current_club_id=NULL WHERE current_club_id=?'),
            'club_members'       => $run('DELETE FROM club_members WHERE club_id=?'),
            'clubs'              => $run('DELETE FROM clubs WHERE id=?'),
        ];
    }

    /**
     * Supprime DÉFINITIVEMENT un club, toutes ses données et ses PDF archivés,
     * sans conservation légale : réservé à la purge des clubs dont la
     * conservation est échue et aux clubs vides. Suppression demandée par un
     * utilisateur → ClubRetention::retire.
     *
     * @return array<string,int>
     */
    public static function deleteClub(string $clubId): array
    {
        $paths  = DiveArchive::documentPathsForClub($clubId);
        $counts = Db::transaction(static fn(PDO $pdo): array => self::deleteClubRows($pdo, $clubId));
        $counts['files'] = DiveArchive::unlinkDocuments($paths);
        DiveArchive::removeClubDirectory($clubId);
        return $counts;
    }

    /**
     * Supprime les clubs personnels VIDES de l'utilisateur dont il est le seul
     * membre (appelé après l'acceptation d'une invitation : le club créé
     * automatiquement à la première connexion n'a plus d'objet).
     * $unnamedOnly : seulement ceux dont le nom n'a jamais été renseigné
     * (création d'un club, adhésion acceptée : un club personnel que
     * l'utilisateur a nommé reste le sien).
     *
     * @return string[] identifiants des clubs supprimés
     */
    public static function removeEmptyPersonalClubs(int $userId, string $keepClubId, bool $unnamedOnly = false): array
    {
        $rows = Db::all(
            'SELECT c.id FROM clubs c
               JOIN club_members m ON m.club_id = c.id AND m.user_id = ?
              WHERE c.auto_created_for = ? AND c.id <> ?' . ($unnamedOnly ? " AND c.nom = ''" : '') . '
                AND (SELECT COUNT(*) FROM club_members m2 WHERE m2.club_id = c.id) = 1',
            [$userId, $userId, $keepClubId]
        );
        $removed = [];
        foreach ($rows as $r) {
            $id = (string)$r['id'];
            if (!self::isEmpty($id)) continue;
            self::deleteClub($id);
            $removed[] = $id;
        }
        return $removed;
    }
}
