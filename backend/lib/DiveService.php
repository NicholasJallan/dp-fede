<?php
declare(strict_types=1);

/**
 * Écritures des plongées (POST / PATCH /api/dives) : cycle de vie
 * prepared → in_progress → archived, fiche figée à l'archivage (A322-72).
 *
 * Chaque écriture se fait dans une transaction ; le PATCH verrouille la ligne
 * (SELECT … FOR UPDATE) : un archivage concurrent ne peut plus être suivi
 * d'une réécriture d'answers / palanquees. Les refus lèvent DiveRefusal,
 * traduite en réponse JSON par la route.
 */
final class DiveService
{
    /**
     * Palanquées et réponses à contrôler (règles dures) pour cette transition,
     * ou null. Seul l'archivage est contrôlé, sur l'état fusionné (corps, sinon
     * stocké) : une mise à l'eau n'est JAMAIS refusée par le serveur, les
     * plongeurs sont déjà partis quand la requête arrive.
     *
     * @param array{answers?: ?string, palanquees?: ?string} $stored
     * @return array{palanquees: array, answers: array}|null
     */
    public static function rulesInput(string $curStatus, ?string $newStatus, array $body, array $stored): ?array
    {
        if ($curStatus === 'archived') return null;
        if ($newStatus === 'archived') {
            return [
                'palanquees' => array_key_exists('palanquees', $body)
                    ? (array)$body['palanquees']
                    : self::decodeList($stored['palanquees'] ?? null),
                'answers' => !empty($body['answers'])
                    ? (array)$body['answers']
                    : self::decodeList($stored['answers'] ?? null),
            ];
        }
        return null;
    }

    /** Mêmes erreurs que ruleViolations(), en un seul message ; null si aucune. */
    public static function rulesErrors(array $palanquees, array $answers, string $clubId): ?string
    {
        return implode(' | ', self::ruleViolations($palanquees, $answers, $clubId)) ?: null;
    }

    /**
     * Erreurs bloquantes des règles (Rules::validateDive) avec les plongeurs
     * du club et le niveau encadrant du cadre (associatif / SCA).
     * @return list<string>
     */
    public static function ruleViolations(array $palanquees, array $answers, string $clubId): array
    {
        if (empty($palanquees)) return [];

        $ids = [];
        foreach ($palanquees as $pal) {
            foreach ($pal['membres'] ?? [] as $m) {
                if (empty($m['_bapteme']) && !empty($m['diverId'])) $ids[(string)$m['diverId']] = true;
            }
        }
        $club = Db::row('SELECT jurisdiction, structure_type FROM clubs WHERE id=?', [$clubId]);

        // Réglementation du lieu : le pays du site enregistré prime sur ce
        // que le client a déduit (answers.jurisdiction n'est jamais lu).
        $site = !empty($answers['site_id'])
            ? Db::row('SELECT pays_code FROM sites WHERE id=? AND club_id=?', [(string)$answers['site_id'], $clubId])
            : null;
        $answers['jurisdiction'] = self::diveJurisdiction($site, $answers, $club);
        $pf = $answers['jurisdiction'] === 'PF';
        // Polynésie : pas de cadre SCA du Code du sport (niveaux réécrits par
        // le diplôme pro) ; la structure (lucrative ou non, LP 5) est celle
        // enregistrée, jamais celle envoyée par le client.
        $cadrePro = !$pf && Encadrement::isCadrePro($club['structure_type'] ?? null);
        if ($pf) $answers['structure_type'] = $club['structure_type'] ?? null;

        $diversById = [];
        if ($ids) {
            $ids  = array_keys($ids);
            $phs  = implode(',', array_fill(0, count($ids), '?'));
            $rows = Db::all(
                "SELECT id, nom, prenom, niveau_plongeur, niveau_encadrant,
                        aptitudes_sup, qualifs, medical, date_naissance, pf
                   FROM divers
                  WHERE id IN ({$phs}) AND club_id=? AND deleted_at IS NULL",
                [...$ids, $clubId]
            );
            foreach ($rows as $row) {
                $row = self::withPfProfile(self::withGasQualifs(Encadrement::applyToRow($row, $cadrePro)));
                $row['aptitudes_sup'] = json_decode($row['aptitudes_sup'] ?? '[]', true) ?? [];
                $diversById[$row['id']] = $row;
            }
            // Plongeur supprimé de l'annuaire ou créé hors ligne et pas encore
            // synchronisé : pas de refus (la fiche doit pouvoir être archivée,
            // A322-72), mais il échappe à la validation → journalisé.
            $unknown = count(array_diff($ids, array_keys($diversById)));
            if ($unknown > 0) Log::action('dive.unknown_divers', ['club_id' => $clubId, 'count' => $unknown]);
        }

        $dp = null;
        if (!empty($answers['dp_id'])) {
            $dpRow = Db::row(
                'SELECT id, niveau_encadrant, qualifs, aptitudes_sup, medical, pf
                   FROM divers WHERE id=? AND club_id=? AND deleted_at IS NULL',
                [$answers['dp_id'], $clubId]
            );
            if ($dpRow) $dp = self::withPfProfile(self::withGasQualifs(Encadrement::applyToRow($dpRow, $cadrePro)));
        }
        // DP absent de l'annuaire : niveau déclaré dans la plongée (en
        // Polynésie, PfRules le lit directement dans answers.dp_qual).
        if (!$dp && !$pf && !empty($answers['dp_qual'])) {
            $dp = ['niveau_encadrant' => $answers['dp_qual'], 'nitrox' => [], 'trimix' => []];
        }

        $rules  = RulesFor::forJurisdiction($answers['jurisdiction']);
        $result = $rules::validateDive($palanquees, $diversById, $answers, $dp);
        return $result['ok'] ? [] : array_values($result['errors']);
    }

    /**
     * Juridiction d'une plongée : pays du site enregistré (même vide : on
     * retombe alors sur le club, pas sur le client) ; site inconnu du serveur
     * (créé hors ligne, pas encore synchronisé) : pays recopié dans
     * answers.site_pays_code ; sinon juridiction du club.
     *
     * @param array{pays_code?: ?string}|null $site
     * @param array{jurisdiction?: ?string}|null $club
     */
    public static function diveJurisdiction(?array $site, array $answers, ?array $club): string
    {
        $pays = $site !== null
            ? ($site['pays_code'] ?? null)
            : (isset($answers['site_pays_code']) ? (string)$answers['site_pays_code'] : null);
        return Jurisdiction::resolve($pays, $club['jurisdiction'] ?? null);
    }

    /**
     * Écarts à inscrire sur la fiche à l'archivage. Plongée réellement partie :
     * elle est archivée avec ses écarts, un refus la laisserait sans archive.
     * Jamais partie : refus 422, la préparation reste à corriger.
     * Contrôle la composition réelle, sans les plongeurs qui n'ont pas plongé.
     * @return list<string>
     */
    private static function deviations(array $palanquees, array $answers, string $clubId, bool $started, mixed $renderState): array
    {
        $dived      = $started ? Abandons::without($palanquees, Abandons::fromState($renderState)) : $palanquees;
        $violations = self::ruleViolations($dived, $answers, $clubId);
        if ($violations && !$started) throw new DiveRefusal(422, implode(' | ', $violations));
        return $violations;
    }

    private static function encodeDeviations(array $deviations): ?string
    {
        return $deviations ? (string)json_encode($deviations, JSON_UNESCAPED_UNICODE) : null;
    }

    /**
     * POST /api/dives (après le contrôle d'idempotence du client_uuid).
     * @return array{id: string, documents_status: ?string, revision: int}
     */
    public static function create(string $clubId, string $userId, array $body, ?callable $onArchived = null): array
    {
        $clientUuid = isset($body['client_uuid']) && SyncHelpers::isValidUuid((string)$body['client_uuid'])
            ? (string)$body['client_uuid'] : null;
        $status = (DiveStatus::fromInput($body['status'] ?? null) ?? DiveStatus::Prepared)->value;
        $date   = DiveDates::toMysql(self::str($body, 'date_plongee'));

        $rsJson   = !empty($body['render_state']) ? self::renderStateJson($body['render_state']) : null;
        $archived = $status === 'archived';
        $started  = $status === 'in_progress' || DiveSafety::hasStarted(['status' => null] + $body);
        // Plongée créée archivée (synchro d'une session faite hors ligne).
        $ecarts = $archived
            ? self::deviations((array)($body['palanquees'] ?? []), (array)($body['answers'] ?? []), $clubId, $started, $body['render_state'] ?? null)
            : [];
        $id = Db::uuid();

        Db::transaction(static function (PDO $pdo) use ($id, $clubId, $userId, $clientUuid, $status, $date, $body, $rsJson, $archived, $ecarts): void {
            // closed_at = heure SERVEUR (base de la conservation légale).
            $pdo->prepare(
                'INSERT INTO dives
                 (id, club_id, user_id, client_uuid, status, site_nom, date_plongee, planned_at,
                  dp_nom, dp_qual, activite, answers, palanquees, drive_link,
                  started_at, revision_device, ecarts, closed_at, documents_status)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,' . ($archived ? "NOW(),'pending'" : 'NULL,NULL') . ')'
            )->execute([
                $id, $clubId, $userId, $clientUuid, $status,
                mb_substr(self::str($body, 'site_nom'), 0, 255),
                $date,
                $date, // planned_at = date_plongee à la création
                mb_substr(self::str($body, 'dp_nom'), 0, 200),
                mb_substr(self::str($body, 'dp_qual'), 0, 20),
                mb_substr(self::str($body, 'activite'), 0, 50),
                json_encode($body['answers'] ?? [], JSON_UNESCAPED_UNICODE),
                json_encode($body['palanquees'] ?? [], JSON_UNESCAPED_UNICODE),
                mb_substr(self::str($body, 'drive_link'), 0, 500),
                DiveDates::toMysql(self::str($body, 'started_at')),
                DiveSafety::deviceId($body),
                self::encodeDeviations($ecarts),
            ]);
            if ($rsJson !== null) {
                $pdo->prepare('INSERT INTO dive_runtime_state (dive_id, state) VALUES (?,?)')->execute([$id, $rsJson]);
            }
            DiveJournal::record('created', ['id' => $id, 'club_id' => $clubId, 'revision' => 1], $body);
        });

        Log::action('dive.created', ['dive_id' => $id, 'club_id' => $clubId]);
        if ($archived) self::announceArchived($id, $clubId, count($ecarts), $onArchived);
        return ['id' => $id, 'documents_status' => $archived ? 'pending' : null, 'revision' => 1];
    }

    /** Après COMMIT : journalise et produit participants et PDF. */
    private static function announceArchived(string $id, string $clubId, int $deviations, ?callable $onArchived): void
    {
        Log::action('dive.archived', ['dive_id' => $id, 'club_id' => $clubId]);
        if ($deviations > 0) Log::action('dive.archived_with_deviations', ['dive_id' => $id, 'count' => $deviations]);
        ($onArchived ?? DiveArchive::onArchived(...))($id);
    }

    /**
     * PATCH /api/dives/:id. Tant que la plongée n'est pas archivée, tous les
     * champs sont modifiables ; archivée (fiche figée, A322-72), seul
     * drive_link l'est, un render_state différent du stocké est refusé et un
     * rejeu du PATCH d'archivage réussit sans rien écrire. closed_at est posé
     * par le SERVEUR (base de la conservation légale).
     *
     * Plongée commencée : jamais refusée pour ses règles, jamais ramenée à
     * « préparée », rétablie si elle avait été supprimée entre-temps. Une
     * version refusée (conflit, fiche figée) reste dans le journal.
     *
     * @return array{id: string, status: string, drive_link: ?string, documents_status: ?string, revision: int}
     */
    public static function patch(string $clubId, string $idOrUuid, array $body, ?callable $onArchived = null): array
    {
        $row = null;
        try {
            $done = Db::transaction(static function (PDO $pdo) use ($clubId, $idOrUuid, $body, &$row): array {
                $row = self::lockRow($pdo, $clubId, $idOrUuid);
                if (!$row) throw new DiveRefusal(404, 'Plongée introuvable');
                return $row['status'] === 'archived'
                    ? self::patchArchived($pdo, $row, $body)
                    : self::patchOpen($pdo, $row, $body);
            });
        } catch (DiveRefusal $e) {
            // Hors de la transaction annulée : la version refusée est conservée.
            $kept = [DiveSafety::REVISION_CONFLICT, DivePolicy::ARCHIVED_IMMUTABLE];
            if ($row && in_array($e->errorCode, $kept, true)) DiveJournal::record('refused', $row, $body);
            throw $e;
        }

        $id = (string)$row['id'];
        if ($done['archiving']) self::announceArchived($id, $clubId, $done['deviations'], $onArchived);
        $fresh = Db::row('SELECT id, status, drive_link, documents_status, revision FROM dives WHERE id=?', [$id])
            ?? ['id' => $id, 'status' => null, 'drive_link' => null, 'documents_status' => null];
        return ['revision' => (int)($fresh['revision'] ?? $done['revision'])] + $fresh;
    }

    /**
     * DELETE /api/dives/:id (suppression logique) : seulement une plongée jamais partie.
     * @return string identifiant serveur de la plongée supprimée
     */
    public static function delete(string $clubId, string $idOrUuid): string
    {
        return Db::transaction(static function (PDO $pdo) use ($clubId, $idOrUuid): string {
            $row = self::lockRow($pdo, $clubId, $idOrUuid);
            if (!$row || !empty($row['deleted_at'])) throw new DiveRefusal(404, 'Plongée introuvable');
            if ($row['status'] === 'archived') {
                throw new DiveRefusal(422, 'Impossible de supprimer une plongée archivée', DivePolicy::ARCHIVED_IMMUTABLE);
            }
            $id = (string)$row['id'];
            if (DiveSafety::hasStarted($row, DiveStore::storedRenderState($id))) {
                throw new DiveRefusal(422, 'Plongée commencée : la fiche de sécurité ne peut plus être supprimée', DiveSafety::DIVE_STARTED);
            }
            $pdo->prepare("UPDATE dives SET deleted_at=NOW() WHERE id=? AND club_id=? AND status='prepared'")->execute([$id, $clubId]);
            DiveJournal::record('deleted', $row, []);
            return $id;
        });
    }

    /** Ligne verrouillée du club, supprimées comprises (une active prime). */
    private static function lockRow(PDO $pdo, string $clubId, string $idOrUuid): ?array
    {
        $st = $pdo->prepare(
            'SELECT id, status, started_at, deleted_at, answers, palanquees, revision, revision_device FROM dives
              WHERE (id=? OR client_uuid=?) AND club_id=?
              ORDER BY (deleted_at IS NULL) DESC, (id = ?) DESC LIMIT 1 FOR UPDATE'
        );
        $st->execute([$idOrUuid, $idOrUuid, $clubId, $idOrUuid]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row ? ['club_id' => $clubId, 'revision' => (int)($row['revision'] ?? 1)] + $row : null;
    }

    /**
     * Fiche figée : lien Drive seulement, ou rejeu identique de l'archivage.
     * @return array{archiving: false, deviations: 0, revision: int}
     */
    private static function patchArchived(PDO $pdo, array $row, array $body): array
    {
        $id        = (string)$row['id'];
        $newStatus = DiveStatus::fromInput($body['status'] ?? null)?->value;
        if ($newStatus !== null && $newStatus !== 'archived') {
            throw new DiveRefusal(422, "Impossible de modifier le statut d'une plongée archivée", DivePolicy::ARCHIVED_IMMUTABLE);
        }
        $violation = DivePolicy::archivedPatchViolation($body, DiveStore::storedRenderState($id));
        if ($violation !== null) throw new DiveRefusal(422, $violation, DivePolicy::ARCHIVED_IMMUTABLE);

        if (isset($body['drive_link'])) {
            $pdo->prepare('UPDATE dives SET drive_link=? WHERE id=? AND club_id=?')
                ->execute([mb_substr(self::str($body, 'drive_link'), 0, 500), $id, $row['club_id']]);
        } elseif ($newStatus !== 'archived') {
            throw new DiveRefusal(422, 'Aucun champ à mettre à jour');
        }
        return ['archiving' => false, 'deviations' => 0, 'revision' => $row['revision']];
    }

    /** @return array{archiving: bool, deviations: int, revision: int} */
    private static function patchOpen(PDO $pdo, array $row, array $body): array
    {
        $id      = (string)$row['id'];
        $state   = DiveStore::storedRenderState($id);
        $started = DiveSafety::hasStarted($row, $state);
        if (!empty($row['deleted_at'])) {
            if (!$started && !DiveSafety::hasStarted($body)) throw new DiveRefusal(404, 'Plongée introuvable');
            $pdo->prepare('UPDATE dives SET deleted_at=NULL WHERE id=?')->execute([$id]);
            DiveJournal::record('restored', $row, $body);
            Log::action('dive.restored', ['dive_id' => $id]);
        }
        if ($started) $body = self::withoutStepBack($row, $body);

        $newStatus = DiveStatus::fromInput($body['status'] ?? null)?->value;
        [$sets, $params] = self::mutableSets($body, $newStatus);
        $hasState = isset($body['render_state']);
        if (!$sets && !$hasState) throw new DiveRefusal(422, 'Aucun champ à mettre à jour');

        $changed = DiveSafety::changedFields($body, $row, $state);
        if ($changed && DiveSafety::isOutdated($body, $row)) {
            throw new DiveRefusal(409, 'Plongée modifiée entre-temps sur un autre appareil', DiveSafety::REVISION_CONFLICT);
        }
        // Un client qui aurait ouvert la plongée sans son contenu (hors
        // ligne) ne doit pas vider une composition existante.
        if (self::isEmptyPayload($body) && self::decodeList($row['palanquees'] ?? null)) {
            throw new DiveRefusal(409, 'Mise à jour refusée : elle viderait une plongée existante', 'EMPTY_OVERWRITE_REFUSED');
        }

        $input  = self::rulesInput((string)$row['status'], $newStatus, $body, $row);
        $ecarts = $input === null ? [] : self::deviations(
            $input['palanquees'], $input['answers'], (string)$row['club_id'],
            $started || DiveSafety::hasStarted(['status' => null] + $body),
            $body['render_state'] ?? $state
        );
        if ($ecarts) {
            $sets[]   = 'ecarts=?';
            $params[] = self::encodeDeviations($ecarts);
        }

        if ($hasState && !DiveStore::writeRuntimeStateUnlessArchived($id, self::renderStateJson($body['render_state']))) {
            throw new DiveRefusal(422, DivePolicy::ARCHIVED_MESSAGE, DivePolicy::ARCHIVED_IMMUTABLE);
        }
        if ($sets) {
            $pdo->prepare('UPDATE dives SET ' . implode(',', $sets) . ' WHERE id=? AND club_id=?')
                ->execute([...$params, $id, $row['club_id']]);
        }
        $transition = $newStatus !== null && $newStatus !== $row['status'];
        $revision   = $changed || $transition ? self::bumpRevision($pdo, $row, $body, $transition ? $newStatus : null) : $row['revision'];
        return ['archiving' => $newStatus === 'archived', 'deviations' => count($ecarts), 'revision' => $revision];
    }

    /** Une plongée partie ne redevient pas « préparée » et garde sa première heure de mise à l'eau. */
    private static function withoutStepBack(array $row, array $body): array
    {
        $drop = [];
        if (($body['status'] ?? null) === 'prepared') $drop['status'] = true;
        if (!empty($row['started_at'])) $drop['started_at'] = true;
        return array_diff_key($body, $drop);
    }

    /**
     * Nouvelle version du contenu, attribuée à l'appareil. updated_at (curseur
     * de synchronisation) est préservé : seul un changement visible dans les
     * listes doit provoquer une relecture chez les autres membres.
     */
    private static function bumpRevision(PDO $pdo, array $row, array $body, ?string $transitionTo): int
    {
        $revision = $row['revision'] + 1;
        $pdo->prepare('UPDATE dives SET revision=?, revision_device=?, updated_at=updated_at WHERE id=?')
            ->execute([$revision, DiveSafety::deviceId($body), $row['id']]);
        $kind = match ($transitionTo) {
            'in_progress' => 'started',
            'archived'    => 'archived',
            default       => 'saved',
        };
        DiveJournal::record($kind, ['revision' => $revision] + $row, $body);
        return $revision;
    }

    /** Vrai si le corps porte answers ET palanquees vides (état jamais chargé). */
    public static function isEmptyPayload(array $body): bool
    {
        if (!array_key_exists('answers', $body) || !array_key_exists('palanquees', $body)) return false;
        return empty($body['answers']) && empty($body['palanquees']);
    }

    /**
     * Colonnes modifiables tant que la plongée n'est pas archivée.
     * @return array{0: list<string>, 1: list<mixed>}
     */
    private static function mutableSets(array $body, ?string $newStatus): array
    {
        $sets = [];
        $params = [];
        foreach (['answers', 'palanquees'] as $k) {
            if (isset($body[$k])) {
                $sets[]   = "{$k}=?";
                $params[] = json_encode($body[$k], JSON_UNESCAPED_UNICODE);
            }
        }
        foreach (['site_nom' => 255, 'dp_nom' => 200, 'dp_qual' => 20, 'activite' => 50] as $k => $max) {
            if (isset($body[$k])) {
                $sets[]   = "{$k}=?";
                $params[] = mb_substr(self::str($body, $k), 0, $max);
            }
        }
        foreach (['date_plongee', 'planned_at', 'started_at'] as $k) {
            if (isset($body[$k])) {
                $sets[]   = "{$k}=?";
                $params[] = DiveDates::toMysql(self::str($body, $k));
            }
        }
        if (isset($body['drive_link'])) {
            $sets[]   = 'drive_link=?';
            $params[] = mb_substr(self::str($body, 'drive_link'), 0, 500);
        }
        if ($newStatus !== null) {
            $sets[]   = 'status=?';
            $params[] = $newStatus;
            if ($newStatus === 'archived') {
                $sets[] = 'closed_at=NOW()';
                // Posé avec le statut : une plongée archivée n'a jamais
                // documents_status NULL (bin/documents.php --retry la reprend).
                $sets[] = "documents_status='pending'";
            }
        }
        return [$sets, $params];
    }

    /** @return list<mixed> */
    private static function decodeList(?string $json): array
    {
        $v = $json === null ? null : json_decode($json, true);
        return is_array($v) ? $v : [];
    }

    private static function str(array $body, string $key): string
    {
        $v = $body[$key] ?? '';
        return is_scalar($v) ? (string)$v : '';
    }

    private static function renderStateJson(mixed $value): string
    {
        try {
            return Validate::encodeJsonObject($value, DivePolicy::RENDER_STATE_MAX_BYTES, 'render_state');
        } catch (InvalidArgumentException $e) {
            throw new DiveRefusal(422, $e->getMessage());
        }
    }

    /** Profil polynésien saisi (colonne JSON pf) et diplôme pro (qualifs.diplome) pour PfProfile. */
    private static function withPfProfile(array $row): array
    {
        $pf = is_string($row['pf'] ?? null) ? json_decode($row['pf'], true) : ($row['pf'] ?? null);
        $row['pf'] = is_array($pf) ? $pf : null;
        $qualifs = json_decode(is_string($row['qualifs'] ?? null) ? $row['qualifs'] : '[]', true);
        $row['diplome_pro'] = is_array($qualifs) ? ($qualifs['diplome'] ?? null) : null;
        return $row;
    }

    /** qualifs JSON → listes nitrox / trimix (même lecture que DiverRecord::decode). */
    private static function withGasQualifs(array $row): array
    {
        $raw = json_decode($row['qualifs'] ?? '[]', true) ?? [];
        if (isset($raw['nitrox']) || isset($raw['trimix'])) {
            $row['nitrox'] = $raw['nitrox'] ?? [];
            $row['trimix'] = $raw['trimix'] ?? [];
        } else {
            $row['nitrox'] = array_values(array_intersect((array)$raw, ['PN', 'PN-C']));
            $row['trimix'] = array_values(array_intersect((array)$raw, ['PTH-40', 'PTH-70', 'PTH-120']));
        }
        return $row;
    }
}
