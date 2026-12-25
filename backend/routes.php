<?php
declare(strict_types=1);

// Table des routes de l'API (contrat : docs/api-club.md).
//
// Sans mention contraire, une route exige un membre de club connecté et toute
// écriture exige le jeton CSRF. Le droit indiqué est contrôlé par le routeur
// avant l'appel du contrôleur. L'ordre compte : une adresse fixe passe avant
// une adresse à paramètre (/dives/day-load avant /dives/{id}).

return new Router([
    // Session et compte
    Route::write('POST', '/api/auth/google', AuthController::google(...), access: Access::Anyone, csrf: CsrfCheck::Origin),
    Route::get('/api/auth/me', AuthController::me(...), access: Access::Anyone),
    Route::write('POST', '/api/auth/logout', AuthController::logout(...), access: Access::Anyone, csrf: CsrfCheck::TokenOrOrigin),
    Route::write('PATCH', '/api/auth/account', AuthController::updateProfile(...)),
    Route::get('/api/account/export', AccountController::export(...), access: Access::User),
    Route::write('DELETE', '/api/account', AccountController::delete(...), access: Access::User),

    // Club courant
    Route::get('/api/club', ClubController::show(...), 'club.read'),
    Route::write('PATCH', '/api/club', ClubController::update(...), 'club.manage'),
    Route::write('DELETE', '/api/club', ClubController::delete(...), 'club.manage'),
    Route::get('/api/club/memberships', ClubController::memberships(...)),
    Route::write('POST', '/api/club/switch', ClubController::switch(...), access: Access::User),
    Route::get('/api/club/alerts', ClubController::alerts(...), 'alerts.read'),
    Route::get('/api/club/stats', ClubController::stats(...), 'stats.read'),

    Route::get('/api/club/drive', ClubDriveController::show(...), 'club.read'),
    Route::write('POST', '/api/club/drive', ClubDriveController::link(...), 'club.manage'),
    Route::write('DELETE', '/api/club/drive', ClubDriveController::unlink(...), 'club.manage'),
    Route::write('POST', '/api/club/drive/retry', ClubDriveController::retry(...), 'club.manage'),

    // Membres : quitter le club soi-même ne demande aucun droit (contrôle dans remove).
    Route::get('/api/club/members', ClubMemberController::index(...), 'members.read'),
    Route::write('PATCH', '/api/club/members/{userId:int}', ClubMemberController::changeRole(...), 'club.manage'),
    Route::write('DELETE', '/api/club/members/{userId:int}', ClubMemberController::remove(...)),
    Route::get('/api/club/join-requests', ClubMemberController::joinRequests(...), 'club.manage'),
    Route::write('POST', '/api/club/join-requests/{id:uuid}/accept', ClubMemberController::acceptJoin(...), 'club.manage'),
    Route::write('POST', '/api/club/join-requests/{id:uuid}/refuse', ClubMemberController::refuseJoin(...), 'club.manage'),

    Route::get('/api/club/invitations', ClubInvitationController::index(...), 'club.manage'),
    Route::write('POST', '/api/club/invitations', ClubInvitationController::create(...), 'club.manage'),
    Route::write('POST', '/api/club/invitations/preview', ClubInvitationController::preview(...), access: Access::User),
    Route::write('POST', '/api/club/invitations/accept', ClubInvitationController::accept(...), access: Access::User),
    Route::write('DELETE', '/api/club/invitations/{id:uuid}', ClubInvitationController::revoke(...), 'club.manage'),

    // Annuaire des clubs
    Route::get('/api/clubs', ClubDirectoryController::search(...), access: Access::User),
    Route::write('POST', '/api/clubs', ClubDirectoryController::create(...), access: Access::User),
    Route::get('/api/clubs/join-requests', ClubDirectoryController::myRequests(...), access: Access::User),
    Route::write('DELETE', '/api/clubs/join-requests/{id:uuid}', ClubDirectoryController::cancelRequest(...), access: Access::User),
    Route::write('POST', '/api/clubs/{id:uuid}/join-requests', ClubDirectoryController::requestJoin(...), access: Access::User),

    // Annuaire des plongeurs et sites
    Route::get('/api/divers', DiverController::index(...), 'divers.read'),
    Route::write('POST', '/api/divers', DiverController::create(...), 'divers.write'),
    Route::write('POST', '/api/divers/import', DiverImportController::import(...), 'divers.import'),
    Route::get('/api/divers/{id}', DiverController::show(...), 'divers.read'),
    Route::write('PUT', '/api/divers/{id}', DiverController::update(...), 'divers.write'),
    Route::write('DELETE', '/api/divers/{id}', DiverController::delete(...), 'divers.write'),

    Route::get('/api/sites', SiteController::index(...), 'sites.read'),
    Route::write('POST', '/api/sites', SiteController::create(...), 'sites.write'),
    Route::get('/api/sites/{id}', SiteController::show(...), 'sites.read'),
    Route::write('PUT', '/api/sites/{id}', SiteController::update(...), 'sites.write'),
    Route::write('DELETE', '/api/sites/{id}', SiteController::delete(...), 'sites.write'),

    // Plongées et documents
    Route::get('/api/dives', DiveController::index(...), 'dives.read'),
    Route::write('POST', '/api/dives', DiveController::create(...), 'dives.write'),
    Route::get('/api/dives/day-load', DiveController::dayLoad(...), 'dives.read'),
    Route::get('/api/dives/{id}', DiveController::show(...), 'dives.read'),
    Route::write('PATCH', '/api/dives/{id}', DiveController::update(...), 'dives.write'),
    Route::write('DELETE', '/api/dives/{id}', DiveController::delete(...), 'dives.write'),
    Route::get('/api/dives/{id}/documents', DiveDocumentController::index(...), 'documents.read'),
    Route::write('POST', '/api/dives/{id}/documents', DiveDocumentController::regenerate(...), 'documents.generate'),
    Route::get('/api/dives/{id}/documents/{type:word}', DiveDocumentController::download(...), 'documents.read'),
    Route::write('POST', '/api/pdf/fiche', PdfController::fiche(...), 'documents.read'),

    Route::get('/api/sync/state', SyncController::state(...)),
    Route::get('/api/proxy/maree', ProxyController::tides(...)),

    // Gestion des comptes
    Route::get('/api/users', UserController::index(...), access: Access::SuperAdmin),
    Route::get('/api/users/stats', UserController::stats(...), access: Access::SuperAdmin),
    Route::write('PATCH', '/api/users/{id:int}/role', UserController::changeRole(...), access: Access::SuperAdmin),
    Route::write('DELETE', '/api/users/{id:int}', UserController::delete(...), access: Access::SuperAdmin),

    // Rapports CSP : envoyés par le navigateur, sans cookie.
    Route::write('POST', '/api/csp/report', CspController::report(...), access: Access::Anyone, csrf: CsrfCheck::None),
]);
