<?php
declare(strict_types=1);

/** Sites du CLUB COURANT ; user_id = auteur. Suppressions logiques, comme les plongeurs. */
final class SiteController
{
    /** ?since=ISO8601 : sites créés, modifiés ou supprimés depuis cette date. */
    public static function index(Request $request): void
    {
        $since = $request->query('since');
        if ($since) {
            $sinceSql = SyncHelpers::parseSinceParam($since);
            $rows = Db::all(
                'SELECT * FROM sites
                 WHERE club_id=? AND (updated_at >= ? OR deleted_at >= ?)
                 ORDER BY nom',
                [$request->clubId(), $sinceSql, $sinceSql]
            );
        } else {
            $rows = Db::all(
                'SELECT * FROM sites WHERE club_id=? AND deleted_at IS NULL ORDER BY nom',
                [$request->clubId()]
            );
        }
        Json::ok(array_map(SiteRecord::decode(...), $rows));
    }

    /** Idempotent et limité au club de façon atomique (cf. DiverController::create). */
    public static function create(Request $request): void
    {
        $v        = SiteRecord::validated($request->body());
        $clientId = $v->nullable('id');
        $id       = $clientId && SyncHelpers::isValidUuid($clientId) ? $clientId : Db::uuid();

        [$sql, $params] = SyncHelpers::clubScopedUpsert('sites', [
            'id' => $id, 'club_id' => $request->clubId(), 'user_id' => $request->userId(),
        ] + SiteRecord::columns($v), ['user_id']);
        Db::q($sql, $params);
        Json::ok(SiteRecord::decode(SiteRecord::findOrAbort($request->clubId(), $id)), 201);
    }

    public static function show(Request $request): void
    {
        Json::ok(SiteRecord::decode(SiteRecord::findOrAbort($request->clubId(), $request->param('id'))));
    }

    public static function update(Request $request): void
    {
        $id = $request->param('id');
        SiteRecord::findOrAbort($request->clubId(), $id);

        $cols = SiteRecord::columns(SiteRecord::validated($request->body()));
        $sets = [...array_map(static fn (string $c): string => "{$c}=?", array_keys($cols)), 'deleted_at=NULL'];
        Db::q(
            'UPDATE sites SET ' . implode(', ', $sets) . ' WHERE id=? AND club_id=?',
            [...array_values($cols), $id, $request->clubId()]
        );
        Json::ok(SiteRecord::decode(SiteRecord::findOrAbort($request->clubId(), $id)));
    }

    public static function delete(Request $request): void
    {
        $id = $request->param('id');
        SiteRecord::findOrAbort($request->clubId(), $id);
        Db::q('UPDATE sites SET deleted_at=NOW() WHERE id=? AND club_id=?', [$id, $request->clubId()]);
        Log::action('site.deleted', ['site_id' => $id, 'club_id' => $request->clubId()]);
        Json::ok(null);
    }
}
