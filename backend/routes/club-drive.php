<?php
declare(strict_types=1);

// Google Drive du club courant (docs/api-club.md). Lecture : tout membre ;
// relier, délier, relancer : responsable (club.manage).

if ($path === '/api/club/drive' || $path === '/api/club/drive/retry') {
    if ($method !== 'GET') Csrf::verify();
    $user      = Auth::require();
    $clubId    = (string)$user['club_id'];
    Club::requirePermission($user, $method === 'GET' ? 'club.read' : 'club.manage');
    $canManage = Club::can($user['club_role'], 'club.manage');

    if ($method === 'GET' && $path === '/api/club/drive') {
        Json::ok(ClubDrive::state($clubId, $canManage));
    }

    // POST /api/club/drive { code } — code de la fenêtre Google.
    if ($method === 'POST' && $path === '/api/club/drive') {
        if (!DriveSecrets::configured()) Json::abort(409, 'Le dépôt Google Drive n\'est pas encore configuré sur le serveur', 'DRIVE_NOT_CONFIGURED');
        $code = Json::body()['code'] ?? null;
        if (!is_string($code) || $code === '' || strlen($code) > 1024) Json::abort(422, 'Code Google manquant');
        try {
            ClubDrive::link($clubId, (int)$user['id'], $code);
        } catch (DiveRefusal $e) {
            throw $e;
        } catch (\RuntimeException $e) {
            error_log('[dp-fede] liaison Drive : ' . $e->getMessage());
            Json::abort(502, 'Google n\'a pas confirmé l\'autorisation. Réessayez.', 'DRIVE_LINK_FAILED');
        }
        Log::action('club.drive_linked', ['club_id' => $clubId]);
        Json::ok(ClubDrive::state($clubId, true), 201);
    }

    if ($method === 'DELETE' && $path === '/api/club/drive') {
        ClubDrive::unlink($clubId);
        Log::action('club.drive_unlinked', ['club_id' => $clubId]);
        Json::ok(ClubDrive::state($clubId, true));
    }

    if ($method === 'POST' && $path === '/api/club/drive/retry') {
        ClubDrive::retryNow($clubId);
        Json::ok(ClubDrive::state($clubId, true));
    }
}
