<?php
declare(strict_types=1);

namespace DpFede\Tests;

use DpFede\Tests\Support\FakeGoogle;
use DpFede\Tests\Support\RecordingPdo;
use PHPUnit\Framework\TestCase;

/** Drive du club : jeton chiffré, dépôt vérifié et sans doublon. SQL réel : deploy/recette-drive.php. */
final class ClubDriveTest extends TestCase
{
    private const CLUB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    private const PDF  = "%PDF-1.4\r\n\r\ncontenu binaire \x00\xff\r\n%%EOF";

    private string $dir;
    private FakeGoogle $google;
    private RecordingPdo $pdo;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/dp-drive-' . bin2hex(random_bytes(4));
        mkdir($this->dir, 0700);
        file_put_contents($this->dir . '/drive.key', base64_encode(random_bytes(32)));
        file_put_contents($this->dir . '/google-client-secret', "secret-client\n");
        \DriveSecrets::useDirectory($this->dir);
        (new \ReflectionProperty(\Config::class, 'cfg'))->setValue(null, ['google' => ['client_id' => 'client-test']]);
        $this->google = (new FakeGoogle())->install();
        $this->pdo    = RecordingPdo::install();
        \Log::capture(static function (): void {});
    }

    protected function tearDown(): void
    {
        array_map('unlink', glob($this->dir . '/*') ?: []);
        rmdir($this->dir);
        \DriveSecrets::useDirectory(null);
        \GoogleDrive::useTransport(null);
        (new \ReflectionProperty(\Config::class, 'cfg'))->setValue(null, null);
        \Log::capture(null);
        RecordingPdo::uninstall();
    }

    public function testTokenIsEncryptedAndBoundToItsClub(): void
    {
        $stored = \DriveSecrets::encrypt('jeton', self::CLUB);
        $this->assertStringNotContainsString('jeton', $stored);
        $this->assertSame('jeton', \DriveSecrets::decrypt($stored, self::CLUB));
        $this->expectException(\RuntimeException::class);
        \DriveSecrets::decrypt($stored, 'autre-club');
    }

    public function testUnavailableWithoutBothSecrets(): void
    {
        $this->assertTrue(\DriveSecrets::configured());
        file_put_contents($this->dir . '/drive.key', 'trop court');
        $this->assertFalse(\DriveSecrets::configured());
        unlink($this->dir . '/google-client-secret');
        $this->assertFalse(\DriveSecrets::configured());
    }

    public function testLinkStoresOnlyTheEncryptedToken(): void
    {
        \ClubDrive::link(self::CLUB, 7, 'code');
        $insert = $this->pdo->matching('/INSERT INTO club_drives/')[0]['params'];
        $this->assertSame([self::CLUB, 'club@example.org', 7], [$insert[0], $insert[1], $insert[3]]);
        $this->assertSame(FakeGoogle::REFRESH, \DriveSecrets::decrypt($insert[2], self::CLUB));
        $this->assertStringNotContainsString(FakeGoogle::REFRESH, serialize($this->pdo->log));
    }

    public function testLinkRefusedWithoutDriveScopeOrDurableToken(): void
    {
        foreach (['DRIVE_SCOPE_MISSING' => ['scope' => 'openid'], 'DRIVE_CONSENT_NEEDED' => ['refreshToken' => null]] as $code => $given) {
            $google = (new FakeGoogle())->install();
            foreach ($given as $k => $v) $google->$k = $v;
            try {
                \ClubDrive::link(self::CLUB, 7, 'code');
                self::fail("Refus {$code} attendu");
            } catch (\DiveRefusal $e) {
                $this->assertSame($code, $e->errorCode);
            }
        }
        $this->assertSame([], $this->pdo->matching('/INSERT INTO club_drives/'));
    }

    public function testDepositIsVerifiedAndNeverDuplicated(): void
    {
        $this->google->uploadFaults = ['lost-reply'];
        try {
            \GoogleDrive::putPdf('acces-temporaire', 'dossier', 'd1-fiche', 'fiche.pdf', self::PDF);
            self::fail('Réponse perdue attendue');
        } catch (\RuntimeException) {
        }
        $file = \GoogleDrive::putPdf('acces-temporaire', 'dossier', 'd1-fiche', 'fiche.pdf', self::PDF);
        $this->assertSame(['fiche.pdf'], $this->google->pdfNames());
        $this->assertSame(hash('sha256', self::PDF), $this->google->files[$file['id']]['sha']);
    }

    public function testCorruptedDepositIsAnErrorThenRepaired(): void
    {
        $this->google->uploadFaults = ['corrupt'];
        try {
            \GoogleDrive::putPdf('acces-temporaire', 'dossier', 'd1-fiche', 'fiche.pdf', self::PDF);
            self::fail('Empreinte différente attendue');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('Empreinte', $e->getMessage());
        }
        \GoogleDrive::putPdf('acces-temporaire', 'dossier', 'd1-fiche', 'fiche.pdf', self::PDF);
        $this->assertCount(1, $this->google->files);
        $this->assertSame(hash('sha256', self::PDF), end($this->google->files)['sha']);
    }

    public function testFolderIsReusedAndRecreatedWhenTrashed(): void
    {
        $id = \GoogleDrive::ensureFolder('acces-temporaire', 'dp-fede', null);
        $this->assertSame($id, \GoogleDrive::ensureFolder('acces-temporaire', 'dp-fede', null));
        $this->google->files[$id]['trashed'] = true;
        $this->assertNotSame($id, \GoogleDrive::ensureFolder('acces-temporaire', 'dp-fede', $id));
    }

    public function testRetriesNeverStopAndAreCapped(): void
    {
        $this->assertSame([60, 120, 240, 21600, 21600], array_map(\ClubDrive::retryDelay(...), [0, 1, 2, 10, 5000]));
    }

    public function testFilenames(): void
    {
        $dive = ['date_plongee' => '2026-10-19 14:30:00', 'site_nom' => 'Étang de Thau / ponton', 'type' => 'fiche'];
        $this->assertSame('2026-10-19-14h30-fiche-securite-Étang-de-Thau-ponton.pdf', \ClubDrive::filename($dive));
        $this->assertSame('2026-10-19-checklist-site.pdf', \ClubDrive::filename(['date_plongee' => '2026-10-19 00:00:00', 'site_nom' => null, 'type' => 'checklist']));
    }

    public function testStateHidesAccountAndErrorFromOtherMembers(): void
    {
        $this->pdo->respond('/FROM club_drives/', [['account_email' => 'a@b.c', 'status' => 'error', 'last_error' => 'x', 'linked_at' => null]]);
        $member = \ClubDrive::state(self::CLUB, false);
        $this->assertSame([true, 'error', null, null], [$member['linked'], $member['status'], $member['account'], $member['error']]);
        $this->assertSame('a@b.c', \ClubDrive::state(self::CLUB, true)['account']);
    }
}
