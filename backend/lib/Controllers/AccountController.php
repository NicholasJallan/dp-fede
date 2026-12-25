<?php
declare(strict_types=1);

/** Droits de l'utilisateur sur ses propres données (RGPD). */
final class AccountController
{
    /**
     * Export JSON (dp-assistant-export/2) : compte, clubs, saisies, sessions.
     * ?download=1 : servi en pièce jointe.
     */
    public static function export(Request $request): void
    {
        RateLimit::hitOrAbort('export', 10, 3600, 'Trop d\'exports. Réessayez dans une heure.', 'u' . $request->userId());

        $export = Account::fetchExport($request->userId());
        Log::action('account.exported');

        if (!empty($request->query('download'))) {
            header('Content-Disposition: attachment; filename="dp-assistant-export-' . date('Y-m-d') . '.json"');
        }
        Json::ok($export);
    }

    /**
     * Suppression définitive. Corps : { "confirm": "SUPPRIMER" }.
     * Refusée (409) au dernier administrateur et au seul responsable d'un club
     * partagé ; les contributions aux clubs partagés y restent, sans auteur.
     */
    public static function delete(Request $request): void
    {
        $uid  = $request->userId();

        $err = Account::deletionError($request->user, $request->body(), Account::otherAdminCount($uid), Account::clubBlockers($uid));
        if ($err !== null) Json::abort($err[0], $err[1], $err[2] ?? null);

        $result = Account::deleteUserData($uid);
        Auth::destroySession();
        Csrf::clear();
        Log::action('account.deleted', ['user_id' => $uid, 'rows' => $result['counts'], 'retained' => $result['retained']]);
        Json::ok([
            'deleted'  => true,
            'retained' => $result['retained'],
            'message'  => ClubRetention::message($result['retained']['fiches'], $result['retained']['until']),
        ]);
    }
}
