<?php
declare(strict_types=1);

/** Curseurs de synchronisation du club courant. */
final class SyncController
{
    /**
     * Dernières modification et suppression par table : le client en déduit ce
     * qu'il doit relire. Un club_id différent du sien lui signale un changement de
     * club (cache local à vider).
     */
    public static function state(Request $request): void
    {
        $clubId = $request->clubId();
        $cursor = static function (string $table) use ($clubId): array {
            // $table : constante interne (divers | sites | dives).
            $r = Db::row("SELECT MAX(updated_at) AS u, MAX(deleted_at) AS d FROM {$table} WHERE club_id=?", [$clubId])
                ?? ['u' => null, 'd' => null];
            return ['updated_at' => SyncHelpers::toIso($r['u']), 'deleted_at' => SyncHelpers::toIso($r['d'])];
        };

        Json::ok([
            'server_time' => date('Y-m-d\TH:i:s'),
            'club_id'     => $clubId,
            'club_role'   => $request->user['club_role'],
            'divers'      => $cursor('divers'),
            'sites'       => $cursor('sites'),
            'dives'       => $cursor('dives'),
        ]);
    }
}
