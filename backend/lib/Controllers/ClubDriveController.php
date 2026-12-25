<?php
declare(strict_types=1);

/** Google Drive du club courant (docs/api-club.md). */
final class ClubDriveController
{
    public static function show(Request $request): void
    {
        Json::ok(ClubDrive::state($request->clubId(), $request->can('club.manage')));
    }

    /** Relie le Drive : { code } reçu de la fenêtre Google. */
    public static function link(Request $request): void
    {
        if (!DriveSecrets::configured()) Json::abort(409, 'Le dépôt Google Drive n\'est pas encore configuré sur le serveur', 'DRIVE_NOT_CONFIGURED');
        $code = $request->body()['code'] ?? null;
        if (!is_string($code) || $code === '' || strlen($code) > 1024) Json::abort(422, 'Code Google manquant');
        try {
            ClubDrive::link($request->clubId(), $request->userId(), $code);
        } catch (DiveRefusal $e) {
            throw $e;
        } catch (\RuntimeException $e) {
            error_log('[dp-fede] liaison Drive : ' . $e->getMessage());
            Json::abort(502, 'Google n\'a pas confirmé l\'autorisation. Réessayez.', 'DRIVE_LINK_FAILED');
        }
        Log::action('club.drive_linked', ['club_id' => $request->clubId()]);
        Json::ok(ClubDrive::state($request->clubId(), true), 201);
    }

    public static function unlink(Request $request): void
    {
        ClubDrive::unlink($request->clubId());
        Log::action('club.drive_unlinked', ['club_id' => $request->clubId()]);
        Json::ok(ClubDrive::state($request->clubId(), true));
    }

    /** Relance les dépôts en échec sans attendre leur prochain essai. */
    public static function retry(Request $request): void
    {
        ClubDrive::retryNow($request->clubId());
        Json::ok(ClubDrive::state($request->clubId(), true));
    }
}
