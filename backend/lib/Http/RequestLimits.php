<?php
declare(strict_types=1);

/** Limites de débit par IP, appliquées avant l'aiguillage. */
final class RequestLimits
{
    private const WRITE_METHODS = ['POST', 'PATCH', 'PUT', 'DELETE'];
    private const WRITE_ROOTS   = ['/api/dives', '/api/divers', '/api/sites', '/api/account', '/api/club', '/api/pdf'];

    public static function apply(string $method, string $path): void
    {
        // Connexion : 10 essais par quart d'heure (force brute sur le retour OAuth).
        if ($method === 'POST' && $path === '/api/auth/google') {
            RateLimit::hitOrAbort('login', 10, 900, 'Trop de tentatives. Réessayez dans 15 minutes.');
        }
        // Rapports CSP : adresse publique (pas d'authentification possible).
        if ($method === 'POST' && $path === '/api/csp/report') {
            RateLimit::hitOrAbort('csp', 30, 60, 'Trop de rapports CSP.');
        }
        // Relais vers des API tierces (SHOM) : le Pi ne doit pas servir de relais ouvert.
        if (str_starts_with($path, '/api/proxy/')) {
            RateLimit::hitOrAbort('proxy', 30, 60, 'Trop de requêtes. Réessayez dans une minute.');
        }
        // Écritures métier : 120/min couvrent l'enregistrement automatique et
        // l'envoi de la file hors ligne (environ 3 éléments par seconde).
        if (in_array($method, self::WRITE_METHODS, true) && self::isWritePath($path)) {
            RateLimit::hitOrAbort('write', 120, 60, 'Trop d\'écritures. Réessayez dans une minute.');
        }
    }

    private static function isWritePath(string $path): bool
    {
        return array_any(self::WRITE_ROOTS, static fn (string $root): bool => str_starts_with($path, $root));
    }
}
