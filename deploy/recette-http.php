<?php
declare(strict_types=1);

// Recette de l'API par HTTP, sessions comprises, sur le VRAI MariaDB du Pi et
// dans une base JETABLE (jamais dp_fede) : le code indiqué est servi par
// `php -S` sur 127.0.0.1, chaque route est appelée avec plusieurs rôles, et la
// transcription (statut, en-têtes utiles, corps) est écrite sans ce qui varie
// (identifiants, dates du jour). Deux versions du code se comparent par `diff`.
//
//   sudo php8.6 recette-http.php /var/www/dp-fede-api /tmp/avant.txt
//   sudo php8.6 recette-http.php /tmp/dp-recette/backend /tmp/apres.txt
//   diff /tmp/avant.txt /tmp/apres.txt
//
// Non appelés : connexion Google, liaison du Drive, marées et rapports CSP
// (services externes ou journal de production).

[, $app, $output] = $argv + [1 => '', 2 => ''];
if ($app === '' || $output === '') exit("Usage : recette-http.php <dossier du backend> <fichier de sortie>\n");
$app = (string)realpath($app);
require $app . '/vendor/autoload.php';

const DB_NAME = 'dp_recette_http';
const PORT    = 8791;
const DOMAIN  = 'dp-fede.bullesenvalais.ch';
const CSRF    = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const SOCKET  = '/run/mysqld/mysqld.sock';

$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION];
$root = new PDO('mysql:unix_socket=' . SOCKET, 'root', '', $opts);
$root->exec('DROP DATABASE IF EXISTS ' . DB_NAME);
$root->exec('CREATE DATABASE ' . DB_NAME . ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
$tmp = sys_get_temp_dir() . '/dp-recette-http-' . bin2hex(random_bytes(4));
mkdir($tmp . '/docs', 0700, true);
file_put_contents($tmp . '/config.php', '<?php return ' . var_export([
    'db'        => ['host' => 'localhost;unix_socket=' . SOCKET, 'name' => DB_NAME, 'user' => 'root', 'pass' => ''],
    'app'       => ['domain' => DOMAIN],
    'documents' => ['path' => $tmp . '/docs'],
], true) . ';');
// Le journal d'actions de la production n'est pas touché.
file_put_contents($tmp . '/front.php', '<?php require_once ' . var_export($app . '/vendor/autoload.php', true)
    . '; Log::capture(static function (): void {}); require ' . var_export($app . '/index.php', true) . ';');

$transcript = [];
$aliases    = [];
/** Retire du texte ce qui change d'une exécution à l'autre. */
function stable(string $text): string
{
    global $aliases;
    $text = (string)preg_replace_callback('/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/', static function (array $m) use (&$aliases): string {
        return $aliases[$m[0]] ??= 'uuid-' . (count($aliases) + 1);
    }, $text);
    $text = (string)preg_replace('/\b[0-9a-f]{64}\b/', '<hex64>', $text);
    return (string)preg_replace('/\b20\d\d-\d\d-\d\d[T ]\d\d:\d\d(:\d\d)?(\.\d+)?(Z|[+-]\d\d:?\d\d)?/', '<date>', $text);
}

/** @return array<mixed>|null données de la réponse */
function call(string $who, string $method, string $path, mixed $body = null, bool $csrf = true, ?string $club = null): ?array
{
    global $transcript;
    $headers = ['Content-Type: application/json', 'Origin: https://' . DOMAIN];
    $cookies = ['dp_csrf=' . CSRF];
    if ($who !== 'anonyme') $cookies[] = 'dp_session=' . str_pad($who, 64, '0');
    if ($csrf) $headers[] = 'X-CSRF-Token: ' . CSRF;
    if ($club !== null) $headers[] = 'X-DP-Club: ' . $club;
    $ch = curl_init('http://127.0.0.1:' . PORT . $path);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 60,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_COOKIE => implode('; ', $cookies),
    ]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, is_string($body) ? $body : json_encode($body, JSON_THROW_ON_ERROR));
    $raw = curl_exec($ch);
    if (!is_string($raw)) throw new RuntimeException("{$method} {$path} : " . curl_error($ch));
    $size    = (int)curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    $payload = substr($raw, $size);
    $kept    = preg_grep('/^(content-type|content-disposition|cache-control|set-cookie|x-content)/i', explode("\r\n", substr($raw, 0, $size))) ?: [];
    if (str_starts_with($payload, '%PDF')) $payload = '<PDF>';
    $sent    = $body === null ? '' : ' ' . (is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_UNICODE));
    $transcript[] = stable("## {$who} {$method} {$path}" . ($csrf ? '' : ' [sans jeton]') . "{$sent}\n"
        . curl_getinfo($ch, CURLINFO_RESPONSE_CODE) . ' ' . implode(' | ', $kept) . "\n{$payload}\n");
    $data = json_decode($payload, true)['data'] ?? null;
    return is_array($data) ? $data : null;
}

$server = null;
try {
    $pdo = new PDO('mysql:unix_socket=' . SOCKET . ';dbname=' . DB_NAME . ';charset=utf8mb4', 'root', '', $opts + [PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    (new ReflectionProperty(Db::class, 'pdo'))->setValue(null, $pdo);
    Migrator::run($pdo, null, $app . '/migrations');

    $club = Db::uuid();
    Db::q("INSERT INTO clubs (id, nom, structure_type) VALUES (?,'Club recette','club')", [$club]);
    $people = [
        1 => ['chef', 'Chef', 'responsable', 'chef@recette.test'], 2 => ['lecteur', 'Lecteur', 'lecture', 'lecteur@recette.test'],
        3 => ['encadrant', 'Encadrant', 'encadrant', 'encadrant@recette.test'], 4 => ['nouveau', 'Nouveau', null, 'nouveau@recette.test'],
        5 => ['super', 'Super', null, Auth::SUPER_ADMIN_EMAIL],
    ];
    foreach ($people as $id => [$key, $nom, $role, $email]) {
        Db::q("INSERT INTO users (id, google_sub, email, nom, prenom, role, current_club_id) VALUES (?,?,?,?,'Test','user',?)", [$id, "g{$id}", $email, $nom, $role ? $club : null]);
        if ($role) Db::q('INSERT INTO club_members (club_id, user_id, role) VALUES (?,?,?)', [$club, $id, $role]);
        Db::q('INSERT INTO sessions (id, user_id, expires_at) VALUES (?,?, NOW() + INTERVAL 6 DAY)', [str_pad($key, 64, '0'), $id]);
    }

    $server = proc_open(
        [PHP_BINARY, '-d', 'display_errors=0', '-S', '127.0.0.1:' . PORT, $tmp . '/front.php'],
        [['file', '/dev/null', 'r'], ['file', $tmp . '/serveur.log', 'w'], ['file', $tmp . '/serveur.log', 'a']],
        $pipes, $app, ['DP_FEDE_CONFIG' => $tmp . '/config.php', 'PATH' => (string)getenv('PATH')]
    );
    if ($server === false) throw new RuntimeException('Serveur PHP non démarré');
    for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', PORT); $i++) usleep(100_000);

    // Session, compte et club
    foreach (['anonyme', 'chef', 'nouveau', 'super'] as $who) call($who, 'GET', '/api/auth/me');
    call('chef', 'PATCH', '/api/auth/account', ['nom' => 'Chef', 'prenom' => 'Anne']);
    call('chef', 'PATCH', '/api/auth/account', ['nom' => 'Chef', 'prenom' => 'Anne'], false);
    call('lecteur', 'PATCH', '/api/auth/account', ['nom' => 'Lecteur', 'prenom' => 'Test', 'club_nom' => 'Pirate']);
    foreach (['chef', 'lecteur', 'nouveau'] as $who) {
        foreach (['/api/club', '/api/club/memberships', '/api/club/members', '/api/club/invitations', '/api/club/join-requests', '/api/club/alerts', '/api/club/alerts?days=5000',
            '/api/club/stats', '/api/club/stats?from=2026-01-01&to=2026-12-31&format=csv', '/api/club/stats?from=x', '/api/club/drive', '/api/clubs?q=rec', '/api/clubs', '/api/clubs/join-requests',
            '/api/sync/state', '/api/users', '/api/proxy/maree', '/api/proxy/maree?lat=48&lng=-4', '/api/proxy/maree?lat=48&lng=-4&date=x'] as $path) call($who, 'GET', $path);
    }
    call('chef', 'PATCH', '/api/club', ['nom' => 'Club recette 2', 'structure_type' => 'club']);
    call('chef', 'PATCH', '/api/club', ['structure_type' => 'inconnu']);
    call('lecteur', 'PATCH', '/api/club', ['nom' => 'Non']);
    call('chef', 'GET', '/api/club', null, true, 'mal-forme');
    call('chef', 'GET', '/api/club', null, true, Db::uuid());

    // Invitations, adhésions, membres
    $inv = call('chef', 'POST', '/api/club/invitations', ['email' => 'nouveau@recette.test', 'role' => 'dp']);
    call('chef', 'POST', '/api/club/invitations', ['email' => 'pas-une-adresse']);
    call('chef', 'POST', '/api/club/invitations', ['email' => 'lecteur@recette.test']);
    $other = call('chef', 'POST', '/api/club/invitations', ['email' => 'autre@recette.test', 'role' => 'lecture']);
    call('chef', 'DELETE', '/api/club/invitations/' . ($other['id'] ?? Db::uuid()));
    call('chef', 'DELETE', '/api/club/invitations/' . Db::uuid());
    foreach (['preview', 'accept', 'accept'] as $step) call('nouveau', 'POST', "/api/club/invitations/{$step}", ['token' => $inv['token'] ?? '']);
    call('nouveau', 'POST', '/api/club/invitations/preview', ['token' => 'faux']);
    $second = call('nouveau', 'POST', '/api/clubs', ['nom' => 'Second club', 'structure_type' => 'club']);
    $secondId = (string)($second['id'] ?? $second['club_id'] ?? Db::uuid());
    call('nouveau', 'POST', '/api/clubs', ['nom' => '']);
    call('nouveau', 'POST', '/api/club/switch', ['club_id' => $club]);
    call('nouveau', 'POST', '/api/club/switch', ['club_id' => Db::uuid()]);
    call('nouveau', 'POST', '/api/club/switch', ['club_id' => $secondId]);
    foreach (['lecteur' => 'accept', 'encadrant' => 'refuse'] as $who => $answer) {
        $req = call($who, 'POST', "/api/clubs/{$secondId}/join-requests", ['message' => 'Bonjour']);
        call($who, 'POST', "/api/clubs/{$secondId}/join-requests", []);
        call('nouveau', 'GET', '/api/club/join-requests');
        call('nouveau', 'POST', '/api/club/join-requests/' . ($req['id'] ?? Db::uuid()) . "/{$answer}", ['role' => 'dp']);
        call('nouveau', 'POST', '/api/club/join-requests/' . ($req['id'] ?? Db::uuid()) . "/{$answer}", ['role' => 'dp']);
    }
    $req = call('super', 'POST', "/api/clubs/{$secondId}/join-requests", []);
    call('super', 'DELETE', '/api/clubs/join-requests/' . ($req['id'] ?? Db::uuid()));
    call('super', 'DELETE', '/api/clubs/join-requests/' . Db::uuid());
    call('chef', 'PATCH', '/api/club/members/3', ['role' => 'dp']);
    call('chef', 'PATCH', '/api/club/members/3', ['role' => 'roi']);
    call('chef', 'PATCH', '/api/club/members/1', ['role' => 'dp']);
    call('chef', 'PATCH', '/api/club/members/99', ['role' => 'dp']);
    call('lecteur', 'DELETE', '/api/club/members/3', null, true, $club);
    call('chef', 'DELETE', '/api/club/members/1');
    call('chef', 'DELETE', '/api/club/members/4');

    // Plongeurs et sites
    $diver = static fn (string $nom, array $more = []): array => $more + ['nom' => $nom, 'prenom' => 'Test', 'niveau_plongeur' => 'N3',
        'medical' => date('Y-m-d', strtotime('-2 months')), 'date_naissance' => '1985-04-12', 'nitrox' => ['PN-C', 'X'], 'recycleurs' => ['Xccr', 'Faux'], 'rifap' => true];
    $ids = [];
    foreach (['dp' => ['Directeur', ['niveau_encadrant' => 'E3']], 'gp' => ['Guide', ['niveau_encadrant' => 'N4']], 'a' => ['Alpha', ['niveau_plongeur' => 'N2']], 'b' => ['Bravo', ['niveau_plongeur' => 'N2']]] as $k => [$nom, $more]) {
        $ids[$k] = (string)(call('chef', 'POST', '/api/divers', $diver($nom, $more))['id'] ?? '');
    }
    $given = Db::uuid();
    foreach ([1, 2] as $_) call('chef', 'POST', '/api/divers', $diver('Rejoué', ['id' => $given]));
    call('nouveau', 'POST', '/api/divers', $diver('Vol', ['id' => $given]), true, $secondId);
    call('chef', 'POST', '/api/divers', ['nom' => '']);
    call('chef', 'POST', '/api/divers', '{illisible');
    call('chef', 'PUT', "/api/divers/{$given}", $diver('Modifié', ['licence_fin' => '2027-09-30', 'diplome_pro' => 'DEJEPS', 'pf' => null]));
    call('chef', 'PUT', '/api/divers/' . Db::uuid(), $diver('Absent'));
    call('lecteur', 'PUT', "/api/divers/{$given}", $diver('Non'), true, $club);
    call('chef', 'GET', "/api/divers/{$given}");
    call('chef', 'DELETE', "/api/divers/{$given}");
    call('chef', 'GET', '/api/divers');
    call('chef', 'GET', '/api/divers?since=2020-01-01T00:00:00Z');
    call('chef', 'GET', '/api/divers?since=hier');
    $csv = "Nom;Prénom;Date de naissance;Niveau\nImport;Un;01/02/1990;N2\nImport;;;\nDirecteur;Test;12/04/1985;N3\n";
    foreach (['?dry_run=1', ''] as $q) call('chef', 'POST', "/api/divers/import{$q}", ['csv' => $csv]);
    call('chef', 'POST', '/api/divers/import', ['rows' => [['nom' => 'Json', 'prenom' => 'Deux', 'niveau_plongeur' => 'N1']]]);
    $vpdive = "Liste des membres,,,\n,,,\n\nNom,Prénom,Email,CACI\nVpdive,Un,un@recette.test," . date('d/m/Y', strtotime('+3 months'))
        . "\nVpdive,Deux,,\n\n\nListe des invités au site,,,\n\nInvité,Trois,,\n";
    foreach (['?dry_run=1', '', ''] as $q) call('chef', 'POST', "/api/divers/import{$q}", ['csv' => $vpdive]);
    foreach ([[], ['csv' => ''], ['csv' => $csv, 'profile' => 'x'], ['csv' => $csv, 'source' => 'manuel']] as $bad) call('chef', 'POST', '/api/divers/import', $bad);

    $site = ['nom' => 'Lac recette', 'milieu' => 'Lac', 'profondeur_max' => 40, 'depart_bord' => true, 'coordonnees' => ['lat' => 46.2, 'lng' => 7.3], 'pays' => 'France', 'pays_code' => 'FR'];
    $siteId = (string)(call('chef', 'POST', '/api/sites', $site)['id'] ?? '');
    call('chef', 'POST', '/api/sites', ['depart_bord' => false] + $site);
    call('chef', 'POST', '/api/sites', ['milieu' => 'Lune'] + $site);
    call('chef', 'PUT', "/api/sites/{$siteId}", ['nom' => 'Lac modifié'] + $site);
    foreach (["/api/sites/{$siteId}", '/api/sites', '/api/sites?since=2020-01-01T00:00:00Z', '/api/sites/' . Db::uuid()] as $path) call('chef', 'GET', $path);
    call('lecteur', 'DELETE', "/api/sites/{$siteId}", null, true, $club);

    // Plongées : cycle complet jusqu'à l'archivage et aux PDF
    $day     = date('Y-m-d');
    $answers = ['date' => $day . 'T10:00', 'milieu' => 'Lac', 'dp_id' => $ids['dp'], 'dp_qual' => 'E3', 'dp_nom' => 'Test DIRECTEUR', 'site_id' => $siteId, 'site_nom' => 'Lac modifié'];
    $pals    = [['id' => 'p1', 'profMax' => 30, 'duree' => 40, 'dtr' => 3, 'melanges' => ['Air'], 'membres' => [
        ['diverId' => $ids['gp'], 'aptitude' => 'GP'], ['diverId' => $ids['a'], 'aptitude' => 'PE40'], ['diverId' => $ids['b'], 'aptitude' => 'PE40'],
    ]]];
    $new  = ['client_uuid' => Db::uuid(), 'status' => 'prepared', 'date_plongee' => $answers['date'], 'answers' => $answers, 'palanquees' => $pals, 'site_nom' => 'Lac modifié', 'render_state' => ['heuresDebut' => new stdClass()]];
    $dive = (string)(call('chef', 'POST', '/api/dives', $new)['id'] ?? '');
    call('chef', 'POST', '/api/dives', $new);
    call('nouveau', 'POST', '/api/dives', $new, true, $secondId);
    call('lecteur', 'POST', '/api/dives', $new, true, $club);
    call('chef', 'POST', '/api/dives', ['status' => 'inconnu'] + $new);
    call('chef', 'POST', "/api/dives/{$dive}/documents");
    call('chef', 'GET', "/api/dives/{$dive}/documents/fiche");
    call('chef', 'PATCH', "/api/dives/{$dive}", ['status' => 'in_progress', 'started_at' => date('c'), 'render_state' => ['heuresDebut' => ['p1' => '10:04']], 'base_revision' => 1]);
    call('chef', 'DELETE', "/api/dives/{$dive}");
    foreach (["/api/dives/{$dive}", '/api/dives', '/api/dives?status=in_progress,x', '/api/dives?status=archived', '/api/dives?since=2020-01-01T00:00:00Z', "/api/dives/day-load?date={$day}",
        "/api/dives/day-load?date={$day}&exclude={$dive}", '/api/dives/day-load?date=x', '/api/dives/' . Db::uuid()] as $path) call('chef', 'GET', $path);
    foreach (['fiche', 'checklist', 'autre'] as $type) call('chef', 'POST', '/api/pdf/fiche', ['dive_id' => $dive, 'type' => $type]);
    call('chef', 'PATCH', "/api/dives/{$dive}", ['status' => 'archived', 'render_state' => ['heuresDebut' => ['p1' => '10:04'], 'heuresFin' => ['p1' => '10:41']]]);
    call('chef', 'PATCH', "/api/dives/{$dive}", ['answers' => []]);
    call('chef', 'PATCH', "/api/dives/{$dive}", ['drive_link' => 'https://drive.google.com/file/d/x']);
    call('chef', 'PATCH', '/api/dives/' . Db::uuid(), ['site_nom' => 'x']);
    foreach (['', '/fiche', '/checklist', '/autre'] as $suffix) call('chef', 'GET', "/api/dives/{$dive}/documents{$suffix}");
    call('lecteur', 'GET', "/api/dives/{$dive}/documents", null, true, $club);
    call('chef', 'POST', "/api/dives/{$dive}/documents");
    $draft = (string)(call('chef', 'POST', '/api/dives', ['client_uuid' => Db::uuid()] + $new)['id'] ?? '');
    foreach ([1, 2] as $_) call('chef', 'DELETE', "/api/dives/{$draft}");
    foreach (['/api/club', '/api/club/stats', '/api/club/alerts', '/api/sync/state', '/api/account/export?download=1'] as $path) call('chef', 'GET', $path);

    // Contenu des PDF (HTML remis à mPDF) : Code du sport, puis Polynésie
    $pfSite = (string)(call('chef', 'POST', '/api/sites', ['nom' => 'Passe recette', 'milieu' => 'En mer', 'pays' => 'Polynésie française', 'pays_code' => 'PF', 'depart_bateau' => true] + $site)['id'] ?? '');
    $pfDive = (string)(call('chef', 'POST', '/api/dives', ['client_uuid' => Db::uuid(), 'site_nom' => 'Passe recette', 'answers' => ['site_id' => $pfSite, 'site_pays_code' => 'PF', 'milieu' => 'En mer', 'site_nom' => 'Passe recette'] + $answers] + $new)['id'] ?? '');
    foreach ([$dive, $pfDive] as $id) {
        foreach (['fiche', 'checklist'] as $type) {
            $row = DivePdf::loadForClub($id, $club) ?? throw new RuntimeException('Plongée absente');
            $transcript[] = stable("## PDF {$type} {$id}\n" . DivePdf::html($row, $type, DivePdf::clubProfile($club)) . "\n");
        }
    }

    // Comptes, puis suppressions
    foreach (['/api/users', '/api/users/stats'] as $path) call('super', 'GET', $path);
    foreach ([[3, 'admin'], [3, 'x'], [5, 'user'], [99, 'user']] as [$id, $role]) call('super', 'PATCH', "/api/users/{$id}/role", ['role' => $role]);
    foreach ([5, 99, 2] as $id) call('super', 'DELETE', "/api/users/{$id}");
    call('nouveau', 'DELETE', '/api/club', []);
    call('nouveau', 'DELETE', '/api/club', ['confirm' => 'SUPPRIMER']);
    call('nouveau', 'DELETE', '/api/account', []);
    call('nouveau', 'DELETE', '/api/account', ['confirm' => 'SUPPRIMER']);
    call('chef', 'POST', '/api/auth/logout');
    call('chef', 'GET', '/api/auth/me');
    call('chef', 'GET', '/api/dives');

    $log = (string)file_get_contents($tmp . '/serveur.log');
    preg_match_all('/^.*(?:PHP |Exception|\[dp-fede\]).*$/m', $log, $m);
    $transcript[] = "## journal du serveur\n" . stable(implode("\n", array_unique((array)preg_replace('/^\[[^\]]+\]\s*/', '', $m[0])))) . "\n";
} finally {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
    $root->exec('DROP DATABASE IF EXISTS ' . DB_NAME);
    exec('rm -rf ' . escapeshellarg($tmp));
}

file_put_contents($output, implode("\n", $transcript));
$errors = count((array)preg_grep('/^500 /m', $transcript));
echo count((array)preg_grep('/^## \S+ (GET|POST|PUT|PATCH|DELETE) /', $transcript)), " appels, {$errors} réponse(s) 500\n";
exit($errors === 0 ? 0 : 1);
