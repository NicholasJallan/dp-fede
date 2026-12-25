<?php
declare(strict_types=1);

/**
 * Annuaire du CLUB COURANT ; user_id = auteur de la fiche.
 * Suppressions logiques, propagées aux appareils par ?since=.
 */
final class DiverController
{
    /** ?since=ISO8601 : fiches créées, modifiées ou supprimées depuis cette date. */
    public static function index(Request $request): void
    {
        $since = $request->query('since');
        if ($since) {
            $sinceSql = SyncHelpers::parseSinceParam($since);
            $rows = Db::all(
                'SELECT * FROM divers
                 WHERE club_id=? AND (updated_at >= ? OR deleted_at >= ?)
                 ORDER BY nom, prenom',
                [$request->clubId(), $sinceSql, $sinceSql]
            );
        } else {
            $rows = Db::all(
                'SELECT * FROM divers WHERE club_id=? AND deleted_at IS NULL ORDER BY nom, prenom',
                [$request->clubId()]
            );
        }
        Json::ok(array_map(DiverRecord::decode(...), $rows));
    }

    /**
     * Idempotent : le client peut envoyer son id (UUID v4), un envoi rejoué par
     * la file hors ligne n'a aucun effet de bord. Écriture limitée au club de
     * façon atomique : l'id d'un autre club laisse sa ligne intacte et répond
     * 404, comme un plongeur inexistant (pas d'oracle d'existence).
     */
    public static function create(Request $request): void
    {
        $body = $request->body();
        $v    = DiverRecord::validated($body, $request->clubId());

        $clientId = $v->nullable('id');
        $id       = $clientId && SyncHelpers::isValidUuid($clientId) ? $clientId : Db::uuid();

        // created_at, user_id (auteur), source et external_id ne sont pas mis à
        // jour : réactivation = même ressource logique.
        [$sql, $params] = SyncHelpers::clubScopedUpsert('divers', [
            'id' => $id, 'club_id' => $request->clubId(), 'user_id' => $request->userId(),
        ] + DiverRecord::columns($body, $v), ['user_id']);
        Db::q($sql, $params);
        Json::ok(DiverRecord::decode(DiverRecord::findOrAbort($request->clubId(), $id)), 201);
    }

    public static function show(Request $request): void
    {
        Json::ok(DiverRecord::decode(DiverRecord::findOrAbort($request->clubId(), $request->param('id'))));
    }

    public static function update(Request $request): void
    {
        $id = $request->param('id');
        DiverRecord::findOrAbort($request->clubId(), $id);

        $body = $request->body();
        $cols = DiverRecord::columns($body, DiverRecord::validated($body, $request->clubId()));
        $sets = [...array_map(static fn (string $c): string => "{$c}=?", array_keys($cols)), 'deleted_at=NULL'];
        Db::q(
            'UPDATE divers SET ' . implode(', ', $sets) . ' WHERE id=? AND club_id=?',
            [...array_values($cols), $id, $request->clubId()]
        );
        Json::ok(DiverRecord::decode(DiverRecord::findOrAbort($request->clubId(), $id)));
    }

    /** Suppression logique, sans effet si elle est rejouée. */
    public static function delete(Request $request): void
    {
        $id = $request->param('id');
        DiverRecord::findOrAbort($request->clubId(), $id);
        Db::q('UPDATE divers SET deleted_at=NOW() WHERE id=? AND club_id=?', [$id, $request->clubId()]);
        Log::action('diver.deleted', ['diver_id' => $id, 'club_id' => $request->clubId()]);
        Json::ok(null);
    }
}
