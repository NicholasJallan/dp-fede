<?php
declare(strict_types=1);

namespace DpFede\Tests;

use DpFede\Tests\Support\RecordingPdo;
use PHPUnit\Framework\TestCase;

/**
 * Une fiche de sécurité commencée ne se perd jamais (lot 1), côté serveur :
 * jamais refusée, jamais supprimée, jamais écrasée sans choix du DP.
 */
final class DiveSafetyTest extends TestCase
{
    private const CLUB  = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    private const MINE  = '11111111-1111-4111-8111-111111111111';
    private const OTHER = '22222222-2222-4222-8222-222222222222';
    private const SOLO  = [['id' => 'p1', 'profMax' => 20, 'membres' => [['diverId' => 'd1', 'aptitude' => 'PA60']]]];
    private const STATE = ['heuresDebut' => ['p1' => '10:04']];

    private RecordingPdo $pdo;
    /** @var list<array{0:string,1:?array}> */
    private array $logged = [];

    protected function setUp(): void
    {
        $this->pdo = RecordingPdo::install();
        $this->logged = [];
        \Log::capture(function (string $kind, ?array $ctx): void { $this->logged[] = [$kind, $ctx]; });
    }

    protected function tearDown(): void
    {
        \Log::capture(null);
        RecordingPdo::uninstall();
    }

    private function stored(array $over = []): array
    {
        return $over + [
            'id' => 'd1', 'status' => 'in_progress', 'started_at' => '2026-10-25 10:04:00', 'deleted_at' => null,
            'answers' => json_encode(['site' => 'Lac']), 'palanquees' => json_encode(self::SOLO),
            'revision' => 5, 'revision_device' => self::MINE,
        ];
    }

    private function givenDive(array $row, ?array $state = null): void
    {
        $this->pdo->respond('/FOR UPDATE/', [$row]);
        $this->pdo->respond('/COALESCE\(r\.state/', $state === null ? [] : [['state' => json_encode($state)]]);
        $this->pdo->respond('/FROM clubs/', [['structure_type' => 'club', 'jurisdiction' => 'FR']]);
        $this->pdo->respond('/FROM divers\s+WHERE/i', [[
            'id' => 'd1', 'nom' => 'Solo', 'prenom' => 'Dan', 'niveau_plongeur' => 'N3', 'niveau_encadrant' => null,
            'aptitudes_sup' => '[]', 'qualifs' => '[]', 'medical' => '2026-01-01', 'date_naissance' => '1990-01-01',
        ]]);
        $this->pdo->respond('/INSERT INTO dive_runtime_state/', [], 1);
    }

    private function refusal(callable $fn): \DiveRefusal
    {
        try {
            $fn();
        } catch (\DiveRefusal $e) {
            return $e;
        }
        self::fail('Refus attendu');
    }

    private function journal(): array
    {
        return array_map(static fn(array $e): string => (string)$e['params'][5], $this->pdo->matching('/INSERT INTO dive_events/'));
    }

    // ── Plongée commencée ──────────────────────────────────────────────────

    public function testHasStarted(): void
    {
        $this->assertFalse(\DiveSafety::hasStarted(['status' => 'prepared', 'started_at' => null]));
        $this->assertTrue(\DiveSafety::hasStarted(['status' => 'in_progress']));
        $this->assertTrue(\DiveSafety::hasStarted(['status' => 'prepared', 'started_at' => '2026-10-25 10:00:00']));
        $this->assertTrue(\DiveSafety::hasStarted(['status' => 'prepared'], json_encode(self::STATE)));
        $this->assertFalse(\DiveSafety::hasStarted(['status' => 'prepared'], '{"heuresDebut":{}}'));
        $this->assertFalse(\DiveSafety::hasStarted(['status' => 'prepared'], 'illisible'));
        $this->assertTrue(\DiveSafety::hasStarted(['render_state' => self::STATE]));
    }

    public function testStartWithInvalidPalanqueesIsNeverRefused(): void
    {
        $this->givenDive($this->stored(['status' => 'prepared', 'started_at' => null]));
        \DiveService::patch(self::CLUB, 'd1', [
            'status' => 'in_progress', 'started_at' => '2026-10-25T10:04', 'palanquees' => self::SOLO, 'render_state' => self::STATE,
        ]);
        $this->assertNotEmpty($this->pdo->matching('/^UPDATE dives SET .*status=\?/'));
        $this->assertContains('COMMIT', $this->pdo->statements());
        $this->assertSame(['started'], $this->journal());
    }

    public function testCreateStartedWithInvalidPalanqueesIsNeverRefused(): void
    {
        $this->givenDive($this->stored());
        $r = \DiveService::create(self::CLUB, '1', [
            'status' => 'in_progress', 'started_at' => '2026-10-25T10:04', 'answers' => ['a' => 1],
            'palanquees' => self::SOLO, 'render_state' => self::STATE,
        ]);
        $this->assertSame(1, $r['revision']);
        $this->assertContains('2026-10-25 10:04:00', $this->pdo->matching('/INSERT INTO dives\s/')[0]['params']);
    }

    public function testStartedDiveNeverGoesBackToPrepared(): void
    {
        $this->givenDive($this->stored(), self::STATE);
        \DiveService::patch(self::CLUB, 'd1', [
            'status' => 'prepared', 'started_at' => '2026-10-25T11:30', 'answers' => ['site' => 'Mer'],
        ]);
        $sql = $this->pdo->matching('/^UPDATE dives SET answers/')[0]['sql'];
        $this->assertStringNotContainsString('status=?', $sql);
        $this->assertStringNotContainsString('started_at', $sql, 'la première mise à l\'eau fait foi');
    }

    // ── Archivage avec écarts ──────────────────────────────────────────────

    public function testStartedDiveIsArchivedWithItsDeviations(): void
    {
        $this->givenDive($this->stored(), self::STATE);
        $archived = [];
        \DiveService::patch(self::CLUB, 'd1', ['status' => 'archived'], function (string $id) use (&$archived): void {
            $archived[] = $id;
        });
        $this->assertSame(['d1'], $archived);
        $update = $this->pdo->matching('/^UPDATE dives SET .*ecarts=\?/')[0];
        $lists = array_filter($update['params'], static fn($p): bool => is_string($p) && str_starts_with($p, '["'));
        $this->assertNotEmpty($lists, 'écarts enregistrés en liste JSON');
        $this->assertContains('dive.archived_with_deviations', array_column($this->logged, 0));
    }

    public function testNeverStartedDiveIsStillRefused(): void
    {
        $this->givenDive($this->stored(['status' => 'prepared', 'started_at' => null]));
        $e = $this->refusal(fn() => \DiveService::patch(self::CLUB, 'd1', ['status' => 'archived'], fn() => null));
        $this->assertSame(422, $e->httpStatus);
    }

    public function testDeviationsArePrintedOnBothSheets(): void
    {
        foreach (['fiche.php', 'fiche-pf.php'] as $file) {
            $src = (string)file_get_contents(__DIR__ . '/../templates/' . $file);
            $this->assertStringContainsString('ecarts.php', $src, $file);
            $this->assertLessThan(stripos($src, 'signature'), strpos($src, 'ecarts.php'), $file);
        }
        $h = static fn($v): string => htmlspecialchars((string)$v, ENT_QUOTES);
        $render = static function (array $ecarts) use ($h): string {
            ob_start();
            require __DIR__ . '/../templates/partials/ecarts.php';
            return (string)ob_get_clean();
        };
        $this->assertSame('', trim($render([])));
        $html = $render(['P1 : palanquée <solo>']);
        $this->assertStringContainsString('P1 : palanquée &lt;solo&gt;', $html);
    }

    // ── Suppression ────────────────────────────────────────────────────────

    public function testStartedDiveCannotBeDeleted(): void
    {
        $this->givenDive($this->stored(['status' => 'prepared', 'started_at' => null]), self::STATE);
        $e = $this->refusal(fn() => \DiveService::delete(self::CLUB, 'd1'));
        $this->assertSame([422, 'DIVE_STARTED'], [$e->httpStatus, $e->errorCode]);
        $this->assertSame([], $this->pdo->matching('/deleted_at=NOW/'));
    }

    public function testArchivedDiveCannotBeDeletedAndUnknownIs404(): void
    {
        $this->givenDive($this->stored(['status' => 'archived']));
        $e = $this->refusal(fn() => \DiveService::delete(self::CLUB, 'd1'));
        $this->assertSame('ARCHIVED_IMMUTABLE', $e->errorCode);
        $this->pdo = RecordingPdo::install();
        $this->assertSame(404, $this->refusal(fn() => \DiveService::delete(self::CLUB, 'x'))->httpStatus);
    }

    public function testPreparedDiveIsDeletedAndJournaled(): void
    {
        $this->givenDive($this->stored(['status' => 'prepared', 'started_at' => null]));
        $this->assertSame('d1', \DiveService::delete(self::CLUB, 'd1'));
        $this->assertCount(1, $this->pdo->matching('/SET deleted_at=NOW/'));
        $this->assertSame(['deleted'], $this->journal());
    }

    public function testStartingADiveDeletedElsewhereRestoresIt(): void
    {
        $this->givenDive($this->stored(['status' => 'prepared', 'started_at' => null, 'deleted_at' => '2026-10-25 09:00:00']));
        \DiveService::patch(self::CLUB, 'd1', ['status' => 'in_progress', 'started_at' => '2026-10-25T10:04']);
        $this->assertCount(1, $this->pdo->matching('/SET deleted_at=NULL/'));
        $this->assertContains('restored', $this->journal());
    }

    public function testEditingADeletedPreparedDiveIsStill404(): void
    {
        $this->givenDive($this->stored(['status' => 'prepared', 'started_at' => null, 'deleted_at' => '2026-10-25 09:00:00']));
        $e = $this->refusal(fn() => \DiveService::patch(self::CLUB, 'd1', ['answers' => ['a' => 1]]));
        $this->assertSame(404, $e->httpStatus);
    }

    // ── Deux appareils ─────────────────────────────────────────────────────

    public function testOlderBaseFromAnotherDeviceIsAConflictAndIsJournaled(): void
    {
        $this->givenDive($this->stored(), self::STATE);
        $e = $this->refusal(fn() => \DiveService::patch(self::CLUB, 'd1', [
            'answers' => ['site' => 'Mer'], 'base_revision' => 4, 'device_id' => self::OTHER,
        ]));
        $this->assertSame([409, 'REVISION_CONFLICT'], [$e->httpStatus, $e->errorCode]);
        $this->assertSame([], $this->pdo->matching('/^UPDATE dives/'));
        $this->assertSame(['refused'], $this->journal());
        $sqls = $this->pdo->statements();
        $journalAt = array_key_first(array_filter($sqls, static fn(string $s): bool => str_starts_with($s, 'INSERT INTO dive_events')));
        $this->assertGreaterThan(array_search('ROLLBACK', $sqls, true), $journalAt, 'journalisé hors de la transaction annulée');
    }

    public function testOlderBaseIsAcceptedWhenNothingWouldBeLost(): void
    {
        $cases = [
            'même appareil (accusé perdu)' => ['answers' => ['site' => 'Mer'], 'base_revision' => 4, 'device_id' => self::MINE],
            'contenu identique'            => ['answers' => ['site' => 'Lac'], 'base_revision' => 4, 'device_id' => self::OTHER],
            'révision à jour'              => ['answers' => ['site' => 'Mer'], 'base_revision' => 5, 'device_id' => self::OTHER],
            'ancien client'                => ['answers' => ['site' => 'Mer']],
            'statut seul'                  => ['status' => 'in_progress', 'base_revision' => 4, 'device_id' => self::OTHER],
        ];
        foreach ($cases as $name => $body) {
            $this->pdo = RecordingPdo::install();
            $this->givenDive($this->stored(), self::STATE);
            \DiveService::patch(self::CLUB, 'd1', $body);
            $this->assertContains('COMMIT', $this->pdo->statements(), $name);
        }
    }

    public function testContentChangeBumpsRevisionWithoutMovingTheSyncCursor(): void
    {
        $this->givenDive($this->stored(), self::STATE);
        \DiveService::patch(self::CLUB, 'd1', ['render_state' => self::STATE + ['pressions' => ['x' => '50']], 'device_id' => self::OTHER]);
        $bump = $this->pdo->matching('/^UPDATE dives SET revision=/');
        $this->assertCount(1, $bump);
        $this->assertSame([6, self::OTHER, 'd1'], $bump[0]['params']);
        $this->assertStringContainsString('updated_at=updated_at', $bump[0]['sql']);
    }

    public function testRefusedChangeOnArchivedDiveIsKeptInTheJournal(): void
    {
        $this->givenDive($this->stored(['status' => 'archived']), self::STATE);
        $e = $this->refusal(fn() => \DiveService::patch(self::CLUB, 'd1', ['render_state' => ['heuresDebut' => ['p1' => '11:00']]]));
        $this->assertSame('ARCHIVED_IMMUTABLE', $e->errorCode);
        $this->assertSame(['refused'], $this->journal());
    }

    public function testJournalFailureNeverBlocksASave(): void
    {
        $this->pdo->respond('/dive_events/', static function (): array { throw new \PDOException('table absente'); });
        $this->givenDive($this->stored(), self::STATE);
        $log = ini_set('error_log', '/dev/null');
        \DiveService::patch(self::CLUB, 'd1', ['answers' => ['site' => 'Mer']]);
        ini_set('error_log', (string)$log);
        $this->assertContains('COMMIT', $this->pdo->statements());
    }

    // ── Club et compte ─────────────────────────────────────────────────────

    public function testClubWithADiveInProgressCannotBeRetired(): void
    {
        $this->pdo->respond("/status='in_progress'/", [['n' => 1]]);
        $e = $this->refusal(fn() => \ClubRetention::retire(self::CLUB));
        $this->assertSame([409, 'DIVES_IN_PROGRESS'], [$e->httpStatus, $e->errorCode]);
        $this->assertSame([], $this->pdo->matching('/^DELETE/'));
    }

    public function testAccountOwningSuchAClubCannotBeDeleted(): void
    {
        $this->pdo->respond('/SELECT m\.club_id/', [['club_id' => self::CLUB]]);
        $this->pdo->respond("/status='in_progress'/", [['n' => 2]]);
        $e = $this->refusal(fn() => \Account::deleteUserData(7));
        $this->assertSame('DIVES_IN_PROGRESS', $e->errorCode);
        $this->assertSame([], $this->pdo->matching('/^DELETE/'));
    }

    // ── Schéma ─────────────────────────────────────────────────────────────

    public function testMigrationForbidsHidingADiveInProgress(): void
    {
        $sql = (string)file_get_contents(__DIR__ . '/../migrations/015_dive_safety.sql');
        $this->assertStringContainsString("CHECK (status <> 'in_progress' OR deleted_at IS NULL)", $sql);
        $this->assertStringContainsString('CREATE TABLE IF NOT EXISTS dive_events', $sql);
    }
}
