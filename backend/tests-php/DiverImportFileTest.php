<?php
declare(strict_types=1);

namespace DpFede\Tests;

use DateTimeImmutable;
use DiverImport;
use DiverImportFile;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Fichiers d'annuaire tels qu'on les reçoit : titre avant l'en-tête, section
 * des invités, classeur Excel. Personnes fictives.
 */
final class DiverImportFileTest extends TestCase
{
    /** Structure de l'export « Profil des membres » de VPDive (docs/import-plongeurs.md). */
    private const VPDIVE = <<<'CSV'
        Liste des membres du club,,,,,
        Exporté le 25/12/2026,,,,,

        Nom,Prénom,Email,Téléphone,CACI,Niveau
        Dupont,Élodie,elodie@example.org,0600000001,15/03/2027,N2
        Martin,Jean,jean@example.org,0600000002,,MF1
        Leroy,Inès,ines@example.org,0600000003,01/10/2026,N3


        Liste des invités au site,,,,,

        Nom,Prénom,Email,Téléphone,CACI,Niveau
        Visiteur,Paul,paul@example.org,,,N1
        Visiteuse,Anne,anne@example.org,,,N1
        CSV;

    private DateTimeImmutable $today;

    protected function setUp(): void
    {
        $this->today = new DateTimeImmutable('2026-12-25');
    }

    public function testVpdiveMemberListIsRecognizedWithoutChoosingItsProfile(): void
    {
        $raw  = mb_convert_encoding(self::VPDIVE, 'ISO-8859-1', 'UTF-8');
        $file = DiverImportFile::read($raw, 'auto');
        $this->assertSame('vpdive', $file['profile']);
        $this->assertSame(
            ['format' => 'csv', 'encoding' => 'Windows-1252', 'separator' => ',', 'header_line' => 4, 'guests' => 2],
            array_diff_key($file['meta'], ['columns' => true])
        );
        $this->assertSame(['Email', 'Téléphone'], $file['meta']['columns']['ignored']);
        $this->assertSame([5, 6, 7], array_column($file['records'], 'line'));
        $this->assertSame('Élodie', $file['records'][0]['data']['prenom']);
    }

    /** CACI de VPDive = fin de validité ; notre fiche garde la date du certificat (validité d'un an). */
    public function testVpdiveCaciIsAnExpiryDate(): void
    {
        $file = DiverImportFile::read(self::VPDIVE, 'vpdive');
        [$valid, $invalid, $warnings] = DiverImport::normalizeAll($file['records'], 'vpdive', $this->today);
        $this->assertSame([[], []], [$invalid, $warnings]);
        $this->assertSame(['2026-03-15', null, '2025-10-01'], array_map(static fn (array $v): ?string => $v['record']['medical'], $valid));
    }

    public function testCaciStaysAnIssueDateInAnOrdinaryFile(): void
    {
        $file = DiverImportFile::read("Nom;CACI\nDupont;01/10/2026\n", 'auto');
        $this->assertSame('auto', $file['profile']);
        $this->assertSame('2026-10-01', DiverImport::normalizeAll($file['records'], 'csv', $this->today)[0][0]['record']['medical']);
    }

    /** @return list<array{string, ?string, int}> valeur lue, certificat déduit, avertissements */
    public static function expiryDates(): array
    {
        return [
            ['29/02/2024', '2023-02-28', 0], // jamais plus tard que la fin annoncée
            ['25/12/2027', '2026-12-25', 0],
            ['26/12/2027', null, 1],         // plus d'un an devant : pas un certificat d'un an
            ['01/01/2020', '2019-01-01', 0],
        ];
    }

    #[DataProvider('expiryDates')]
    public function testExpiryIsConvertedToTheCertificateDate(string $expiry, ?string $issued, int $warnings): void
    {
        $n = DiverImport::normalize(['nom' => 'Dupont', 'caci_fin' => $expiry], 'csv', $this->today);
        $this->assertSame([], $n['errors']);
        $this->assertSame($issued, $n['record']['medical'] ?? null);
        $this->assertCount($warnings, $n['warnings']);
    }

    public function testIssueDateWinsOverExpiryWhenBothAreGiven(): void
    {
        $n = DiverImport::normalize(['nom' => 'Dupont', 'caci' => '2026-05-02', 'caci_fin' => '2027-05-01'], 'csv', $this->today);
        $this->assertSame('2026-05-02', $n['record']['medical'] ?? null);
    }

    public function testOrdinaryFileIsReadAsBefore(): void
    {
        $file = DiverImportFile::read("\xEF\xBB\xBFNom;Prénom\nDupont;\"Jean, Paul\"\n", 'auto');
        $this->assertSame([['line' => 2, 'data' => ['nom' => 'Dupont', 'prenom' => 'Jean, Paul']]], $file['records']);
        $this->assertSame([1, 0, ';'], [$file['meta']['header_line'], $file['meta']['guests'], $file['meta']['separator']]);
    }

    /** @return array<string, array{string, string}> */
    public static function unreadable(): array
    {
        return [
            'classeur .xls'   => ["\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1....", 'Excel'],
            'classeur .xlsx'  => ["PK\x03\x04....", 'Excel'],
            'vide'            => ["\n\n", 'vide'],
            'sans colonne nom' => ["Prénom;Licence\nJean;A1\n", '« nom » introuvable'],
        ];
    }

    #[DataProvider('unreadable')]
    public function testUnreadableFilesExplainWhatToDo(string $raw, string $message): void
    {
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage($message);
        DiverImportFile::read($raw, 'auto');
    }
}
