<?php
declare(strict_types=1);

// Recette du dépôt Google Drive (file d'attente, reprises, conservation) sur le
// VRAI MariaDB du Pi, dans une base JETABLE, avec un Google SIMULÉ : aucun
// appel réseau, aucun vrai jeton.
//
//   sudo php8.6 recette-drive.php [/var/www/dp-fede-api] [FakeGoogle.php]

use DpFede\Tests\Support\FakeGoogle;

$app = rtrim($argv[1] ?? '/var/www/dp-fede-api', '/');
require $app . '/vendor/autoload.php';
require $argv[2] ?? $app . '/tests-php/Support/FakeGoogle.php';

const DB_NAME = 'dp_recette_dives';
const SOCKET  = 'mysql:unix_socket=/run/mysqld/mysqld.sock';
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];
$failures = 0;
function check(bool $ok, string $msg): void
{
    global $failures;
    echo ($ok ? '  ok     ' : '  ÉCHEC  ') . $msg . "\n";
    if (!$ok) $failures++;
}

$root = new PDO(SOCKET, 'root', '', $opts);
$root->exec('DROP DATABASE IF EXISTS ' . DB_NAME);
$root->exec('CREATE DATABASE ' . DB_NAME . ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
$tmp = sys_get_temp_dir() . '/dp-recette-drive-' . bin2hex(random_bytes(4));
mkdir($tmp . '/docs', 0700, true);
try {
    $pdo = new PDO(SOCKET . ';dbname=' . DB_NAME . ';charset=utf8mb4', 'root', '', $opts + [PDO::ATTR_EMULATE_PREPARES => false]);
    (new ReflectionProperty(Db::class, 'pdo'))->setValue(null, $pdo);
    (new ReflectionProperty(Config::class, 'cfg'))->setValue(null, [
        'app' => ['domain' => 'test'], 'documents' => ['path' => $tmp . '/docs'], 'google' => ['client_id' => 'client-test'],
    ]);
    file_put_contents($tmp . '/drive.key', base64_encode(random_bytes(32)));
    file_put_contents($tmp . '/google-client-secret', 'secret');
    DriveSecrets::useDirectory($tmp);
    Log::capture(static function (): void {});
    $google = (new FakeGoogle())->install();
    Migrator::run($pdo, null, $app . '/migrations');

    $club = Db::uuid();
    $pdo->exec("INSERT INTO users (id, email, google_sub, nom, prenom) VALUES (1,'resp@example.org','g1','R','Un'),(2,'dp@example.org','g2','D','Deux')");
    Db::q('INSERT INTO clubs (id, nom) VALUES (?,?)', [$club, 'Club recette']);
    Db::q("INSERT INTO club_members (club_id, user_id, role) VALUES (?,1,'responsable'),(?,2,'responsable')", [$club, $club]);
    $pal  = [['id' => 'p1', 'mode' => 'exploration', 'profMax' => 20, 'membres' => []]];
    $dive = static fn(string $site): string => DiveService::create($club, '1', [
        'client_uuid' => Db::uuid(), 'status' => 'archived', 'site_nom' => $site, 'date_plongee' => '2026-10-19T14:30',
        'answers' => ['site_nom' => $site], 'palanquees' => $pal, 'render_state' => ['heuresDebut' => ['p1' => '14:30']],
    ], DiveArchive::generateDocuments(...))['id'];
    $state = static fn(string $id): array => Db::row('SELECT drive_status, drive_link, documents_status FROM dives WHERE id=?', [$id]);
    $due   = static fn() => $pdo->exec('UPDATE drive_uploads SET next_attempt_at=NOW()');

    $old = $dive('Avant liaison');
    check($state($old)['documents_status'] === 'ok', 'PDF produits');
    check(ClubDrive::process() === ['done' => 0, 'failed' => 0] && $state($old)['drive_status'] === null, 'club sans Drive : rien en file');

    ClubDrive::link($club, 1, 'code');
    check($state($old)['drive_status'] === 'pending', 'liaison : la fiche déjà archivée est mise en file');
    $s = ClubDrive::state($club, true);
    check($s['linked'] && $s['pending'] === 1 && $s['account'] === 'club@example.org', 'état du club : 1 plongée en attente');
    check(ClubDrive::process()['done'] === 2 && $state($old)['drive_status'] === 'ok', 'fiche et check-list déposées, plongée « déposée »');
    check(str_starts_with((string)$state($old)['drive_link'], 'https://drive.google.com/'), 'lien de la fiche enregistré');
    check(in_array('2026-10-19-14h30-fiche-securite-Avant-liaison.pdf', $google->pdfNames(), true), 'nom du fichier : ' . implode(', ', $google->pdfNames()));

    $d = $dive('Pannes');
    $google->uploadFaults = ['network', 'lost-reply'];
    check(ClubDrive::process()['failed'] === 2 && $state($d)['drive_status'] === 'pending', 'réseau coupé et réponse perdue : en attente, non perdue');
    check(ClubDrive::process() === ['done' => 0, 'failed' => 0], 'pas de nouvel essai avant le délai');
    $due();
    check(ClubDrive::process()['done'] === 2 && count($google->pdfNames()) === 4, 'reprise : déposée, sans doublon');

    $d = $dive('Accès retiré');
    $google->accessRevoked = true;
    ClubDrive::process();
    check(ClubDrive::state($club, true)['status'] === 'error' && $state($d)['drive_status'] === 'pending', 'accès retiré chez Google : signalé, fiche gardée en file');
    $google->accessRevoked = false;
    ClubDrive::link($club, 2, 'code');
    check(ClubDrive::process()['done'] === 2 && $state($d)['drive_status'] === 'ok', 'Drive relié de nouveau : file reprise');

    $pdo->exec("UPDATE dive_documents SET sha256=REPEAT('0',64) WHERE dive_id=" . $pdo->quote($d) . " AND type='fiche'");
    DiveArchive::generateDocuments($d);
    ClubDrive::process();
    check(count($google->pdfNames()) === 6 && $state($d)['drive_status'] === 'ok', 'PDF régénéré : copie remplacée, pas de doublon');

    $d = $dive('Départ du responsable');
    ClubDrive::process(0);
    Account::deleteUserData(2);
    check(Db::row('SELECT 1 FROM club_drives') === null && $google->revoked === [FakeGoogle::REFRESH], 'compte supprimé : Drive délié, accès retiré chez Google');
    check($state($d)['drive_status'] === null && $state($d)['documents_status'] === 'ok', 'la fiche reste archivée sur le serveur');

    ClubDrive::link($club, 1, 'code');
    ClubDrive::process();
    ClubRetention::retire($club);
    check(Db::row('SELECT 1 FROM club_drives') === null && Db::row('SELECT 1 FROM drive_uploads') === null, 'club supprimé : liaison et file effacées');
    check((int)Db::row('SELECT COUNT(*) AS n FROM dives')['n'] === 4, 'fiches de moins d\'un an conservées (A322-72)');
} finally {
    $root->exec('DROP DATABASE IF EXISTS ' . DB_NAME);
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($tmp, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST) as $f) {
        $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    }
    rmdir($tmp);
}
echo $failures === 0 ? "\nRECETTE DRIVE OK\n" : "\n{$failures} ÉCHEC(S)\n";
exit($failures === 0 ? 0 : 1);
