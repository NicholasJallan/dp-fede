<?php
declare(strict_types=1);

/**
 * Dépôt des fiches archivées dans le Google Drive des clubs (cron, toutes les
 * deux minutes) : sudo -u www-data php8.6 /var/www/dp-fede-api/bin/drive.php
 * Muet quand il n'y a rien à faire. Code de sortie : 0, ou 1 (erreur fatale).
 */

require __DIR__ . '/cli-bootstrap.php';

try {
    if (!DriveSecrets::configured()) exit(0);
    $result = ClubDrive::process();
    if ($result['done'] + $result['failed'] > 0) {
        cli_out("Drive : {$result['done']} document(s) déposé(s), {$result['failed']} échec(s)");
    }
    exit(0);
} catch (\Throwable $e) {
    cli_err($e->getMessage());
    exit(1);
}
