<?php
declare(strict_types=1);

/**
 * Plongées du club courant. Les refus métier (DiveRefusal) sont convertis en
 * réponse JSON par index.php.
 */
final class DiveController
{
    /** ?status=prepared,in_progress,archived et ?since=ISO8601 (liste incrémentale). */
    public static function index(Request $request): void
    {
        $statuses = array_map(trim(...), explode(',', $request->query('status') ?? ''));
        Json::ok(DiveView::listForClub($request->clubId(), $request->query('since') ?? '', $statuses));
    }

    /**
     * Charge du jour (Polynésie, arrêté n° 199 CM art. 5) : une entrée par
     * plongeur et par palanquée du club ce jour-là. ?date=AAAA-MM-JJ[&exclude=id]
     */
    public static function dayLoad(Request $request): void
    {
        $date = $request->query('date') ?? '';
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) Json::abort(422, 'Date invalide (AAAA-MM-JJ attendu)');
        Json::ok(['date' => $date, 'entries' => DiveDayLoad::forDay($request->clubId(), $date, $request->query('exclude'))]);
    }

    public static function show(Request $request): void
    {
        $row = DivePdf::loadForClub($request->param('id'), $request->clubId());
        if (!$row) Json::abort(404, 'Plongée introuvable');
        Json::ok(DiveView::detail($row, DiveArchive::listForDive((string)$row['id'])));
    }

    /**
     * Idempotent (file hors ligne) : un client_uuid déjà porté par une plongée
     * ACTIVE du club renvoie 200 { id, duplicate: true } ; porté par une plongée
     * d'un autre club ou supprimée, 409 CLIENT_UUID_CONFLICT. Une plongée créée
     * déjà archivée reçoit closed_at = heure du SERVEUR (conservation légale).
     */
    public static function create(Request $request): void
    {
        $body       = $request->body();
        $clubId     = $request->clubId();
        $clientUuid = isset($body['client_uuid']) && SyncHelpers::isValidUuid((string)$body['client_uuid'])
            ? (string)$body['client_uuid'] : null;

        try {
            // Commencée sur un appareil, supprimée depuis un autre : rétablie.
            if ($clientUuid && DiveSafety::hasStarted($body)
                && DivePolicy::isDeletedInClub(DiveStore::rowsByClientUuid($clientUuid), $clubId)) {
                Json::ok(DiveService::patch($clubId, $clientUuid, $body) + ['duplicate' => false]);
            }
            if ($clientUuid) self::respondIfKnown($clientUuid, $clubId);
            $created = DiveService::create($clubId, (string)$request->userId(), $body);
        } catch (PDOException $e) {
            // Deux rejeux simultanés : l'index unique (club_id, client_uuid) a
            // arrêté le second → même réponse qu'un rejeu séquentiel.
            if ($clientUuid && (string)$e->getCode() === '23000') self::respondIfKnown($clientUuid, $clubId);
            throw $e;
        }
        Json::ok([
            'id'               => $created['id'],
            'duplicate'        => false,
            'documents_status' => $created['documents_status'],
            'revision'         => $created['revision'],
        ], 201);
    }

    /**
     * Mise à jour partielle. Plongée archivée (A322-72, fiche figée) : seul
     * drive_link est modifiable, le reste → 422 ARCHIVED_IMMUTABLE ou ignoré
     * (cf. DiveService::patch). closed_at est posé par le SERVEUR.
     */
    public static function update(Request $request): void
    {
        Json::ok(DiveService::patch($request->clubId(), $request->param('id'), $request->body()));
    }

    /** Suppression logique ; refusée si la plongée est archivée ou commencée. */
    public static function delete(Request $request): void
    {
        $id = DiveService::delete($request->clubId(), $request->param('id'));
        Log::action('dive.deleted', ['dive_id' => $id]);
        Json::ok(['id' => $id, 'deleted' => true]);
    }

    /** Répond si le client_uuid est connu (rejeu ou conflit) ; ne rend la main que s'il est inconnu. */
    private static function respondIfKnown(string $clientUuid, string $clubId): void
    {
        [$outcome, $existingId] = DivePolicy::clientUuidOutcome(DiveStore::rowsByClientUuid($clientUuid), $clubId);
        if ($outcome === 'duplicate') Json::ok(['id' => $existingId, 'duplicate' => true]);
        if ($outcome === 'conflict') {
            Json::abort(409, 'Identifiant client de plongée déjà utilisé (autre club ou plongée supprimée)', DivePolicy::CLIENT_UUID_CONFLICT);
        }
    }
}
