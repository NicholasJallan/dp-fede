<?php
declare(strict_types=1);

/**
 * Fermeture d'un club par l'exploitant : export complet, puis même suppression
 * que depuis l'écran Club (ClubRetention::retire) — les fiches archivées de
 * moins d'un an sont conservées (A322-72), une plongée en cours bloque tout.
 *
 *   php bin/close-club.php --club=UUID                             bilan seul, n'écrit rien
 *   php bin/close-club.php --club=UUID --export=DOSSIER --confirm  exporte, vérifie, ferme
 *
 * L'export (JSON + PDF) contient des données personnelles : le récupérer puis
 * l'effacer du serveur. Code de sortie : 0 succès, 1 erreur, 2 usage.
 */

require __DIR__ . '/cli-bootstrap.php';

const EXPORT_QUERIES = [
    'club'         => 'SELECT * FROM clubs WHERE id=?',
    'membres'      => 'SELECT u.nom, u.prenom, u.email, m.role, m.created_at FROM club_members m JOIN users u ON u.id=m.user_id WHERE m.club_id=?',
    'plongeurs'    => 'SELECT * FROM divers WHERE club_id=?',
    'sites'        => 'SELECT * FROM sites WHERE club_id=?',
    'plongees'     => 'SELECT d.*, COALESCE(r.state, d.render_state) AS render_state FROM dives d LEFT JOIN dive_runtime_state r ON r.dive_id=d.id WHERE d.club_id=?',
    'participants' => 'SELECT * FROM dive_participants WHERE club_id=?',
    'documents'    => 'SELECT dive_id, type, sha256, bytes, created_at FROM dive_documents WHERE club_id=?',
];

/** @return array<string, int> lignes écrites par fichier, PDF compris */
function export_club(string $clubId, string $dir): array
{
    if (file_exists($dir) || !mkdir($dir, 0700, true)) throw new RuntimeException("Dossier d'export déjà présent ou impossible à créer : {$dir}");
    $counts = ['pdf' => 0];
    foreach (EXPORT_QUERIES as $name => $sql) {
        $rows = Db::all($sql, [$clubId]);
        $json = json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR);
        if (file_put_contents("{$dir}/{$name}.json", $json) !== strlen($json)) throw new RuntimeException("Écriture incomplète : {$name}.json");
        $counts[$name] = count($rows);
    }
    foreach (Db::all('SELECT dive_id, type FROM dive_documents WHERE club_id=?', [$clubId]) as $doc) {
        // read() vérifie l'empreinte : un PDF absent ou altéré arrête la fermeture.
        $content = DiveArchive::read((string)$doc['dive_id'], (string)$doc['type'])['content'] ?? '';
        if (file_put_contents("{$dir}/{$doc['dive_id']}-{$doc['type']}.pdf", $content) !== strlen($content)) throw new RuntimeException('Écriture incomplète : PDF');
        $counts['pdf']++;
    }
    return $counts;
}

$opts    = getopt('', ['club:', 'export:', 'confirm']);
$clubId  = is_string($opts['club'] ?? null) ? $opts['club'] : '';
$export  = is_string($opts['export'] ?? null) ? $opts['export'] : null;
$confirm = isset($opts['confirm']);
if (!SyncHelpers::isValidUuid($clubId) || $confirm !== ($export !== null)) {
    fwrite(STDERR, "Usage : php bin/close-club.php --club=UUID [--export=DOSSIER --confirm]\n");
    exit(2);
}

try {
    $club = Club::find($clubId) ?? throw new RuntimeException('Club introuvable ou déjà fermé');
    $plan = ClubRetention::planForClub($clubId, new DateTimeImmutable('now'));
    cli_out("Club « {$club['nom']} » : {$plan['count']} fiche(s) conservée(s) jusqu'au " . ($plan['until'] ?? '—'));
    foreach (['club_members', 'divers', 'sites', 'dives'] as $table) {
        cli_out(sprintf('  %s : %d', $table, (int)(Db::row("SELECT COUNT(*) AS n FROM {$table} WHERE club_id=?", [$clubId])['n'] ?? 0)));
    }
    cli_out('  plongées en cours : ' . DiveSafety::countInProgress([$clubId]));
    if ($export === null) {
        cli_out('Bilan seul : rien n\'a été modifié.');
        exit(0);
    }
    cli_out('Export : ' . json_encode(export_club($clubId, $export)));
    $result = ClubRetention::retire($clubId);
    Log::action('club.deleted', ['club_id' => $clubId, 'by' => 'cli', 'rows' => $result['counts'], 'retained' => $result['retained']]);
    cli_out('Club fermé : ' . json_encode($result, JSON_UNESCAPED_UNICODE));
    exit(0);
} catch (\Throwable $e) {
    cli_err($e->getMessage());
    exit(1);
}
