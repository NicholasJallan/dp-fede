<?php
declare(strict_types=1);
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

// Fuseau des dates de plongée : PHP 8 vaut UTC par défaut (PHP 7.4 devinait
// celui du système). Les dates saisies sont locales (France / Suisse).
// Inconditionnel : en PHP 8, ini_get('date.timezone') vaut « UTC » même sans
// réglage, un test « non défini » ne s'appliquerait jamais.
date_default_timezone_set('Europe/Paris');

// Classes de lib/ (classmap) et dépendances (mPDF, php-jwt) : `composer install`,
// exécuté à chaque déploiement.
if (!is_file(__DIR__ . '/vendor/autoload.php')) {
    error_log('[dp-fede] vendor/autoload.php absent : exécuter composer install --no-dev');
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    exit('{"ok":false,"error":"Erreur interne du serveur"}');
}
require_once __DIR__ . '/vendor/autoload.php';

// Filet de sécurité : toute exception non gérée (base indisponible, schéma
// non migré…) renvoie un JSON 500 générique et est journalisée côté serveur,
// sans fuite de détail vers le client.
set_exception_handler(static function (\Throwable $e): void {
    // Refus métier levé par une bibliothèque (ex. DIVES_IN_PROGRESS) : réponse normale.
    if ($e instanceof DiveRefusal) Json::abort($e->httpStatus, $e->getMessage(), $e->errorCode);
    error_log('[dp-fede] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
    }
    Json::abort(500, 'Erreur interne du serveur');
});

// CORS — uniquement le front du même domaine
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = 'https://' . (Config::get('app')['domain'] ?? '');
if ($origin === $allowed) {
    header("Access-Control-Allow-Origin: {$origin}");
    header('Access-Control-Allow-Credentials: true');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, X-DP-Club');
    header('Access-Control-Max-Age: 600');
}

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

$method = $_SERVER['REQUEST_METHOD'];
// HEAD : même routage que GET ; PHP/nginx suppriment automatiquement le corps.
if ($method === 'HEAD') $method = 'GET';
$path   = strtok($_SERVER['REQUEST_URI'] ?? '/', '?');

RequestLimits::apply($method, $path);

$router = require __DIR__ . '/routes.php';
$router->dispatch($method, $path, $_GET);

Json::abort(404, 'Route introuvable');

