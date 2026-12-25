<?php
declare(strict_types=1);

namespace DpFede\Tests;

use DpFede\Tests\Support\RecordingPdo;
use PHPUnit\Framework\TestCase;

/** Plongeurs qui n'ont pas plongé. Cas communs avec tests/abandons.test.js. */
final class AbandonsTest extends TestCase
{
    private const PALS = [
        ['id' => 'p1', 'profMax' => 20, 'duree' => 40, 'membres' => [
            ['diverId' => 'a', 'aptitude' => 'GP'], ['diverId' => 'b', 'aptitude' => 'PE20'], ['diverId' => 'c', 'aptitude' => 'PE20'],
        ]],
        ['id' => 'p2', 'profMax' => 20, 'duree' => 40, 'membres' => [
            ['diverId' => 'd', 'aptitude' => 'PA20'], ['diverId' => 'e', 'aptitude' => 'PA20'],
        ]],
    ];
    private const STATE = [
        'heuresDebut' => ['p1' => '10:00', 'p2' => '10:05'],
        'heuresFin'   => ['p1' => '10:41'],
        'realises'    => ['p1' => ['profMax' => '19', 'duree' => '41', 'dtr' => '3']],
        'abandons'    => [
            'p1-b' => ['heure' => '10:03', 'motif' => 'Masque <cassé>'],
            'p2-d' => ['heure' => '10:08', 'motif' => ''],
            'p2-e' => ['heure' => '10:09'],
        ],
    ];

    private RecordingPdo $pdo;

    protected function setUp(): void
    {
        $this->pdo = RecordingPdo::install();
    }

    protected function tearDown(): void
    {
        RecordingPdo::uninstall();
    }

    public function testSharedFixtures(): void
    {
        $fixtures = json_decode((string)file_get_contents(__DIR__ . '/../../tests/fixtures/abandons.json'), true, 512, JSON_THROW_ON_ERROR);
        foreach ($fixtures['cases'] as $case) {
            $abandons = \Abandons::fromState(['abandons' => $case['abandons']]);
            $actifs   = array_map(
                static fn(array $p): array => array_map(static fn(array $m): string => $m['diverId'] ?? $m['id'], $p['membres']),
                \Abandons::without($case['palanquees'], $abandons)
            );
            $this->assertSame($case['actifs'], $actifs, $case['desc']);
            $none = array_filter($case['palanquees'], static fn(array $p): bool => \Abandons::isPalAbandoned($p, $abandons));
            $this->assertSame($case['non_plongees'], array_column($none, 'id'), $case['desc']);
        }
        $pal = ['id' => 'p', 'membres' => [['diverId' => 'x']]];
        foreach ($fixtures['libelles'] as $case) {
            $abandon = \Abandons::of($pal, $pal['membres'][0], ['p-x' => $case['abandon']]);
            $this->assertNotNull($abandon);
            $this->assertSame($case['texte'], \Abandons::label($abandon));
        }
    }

    public function testToleratesGarbage(): void
    {
        $this->assertSame([], \Abandons::fromState('pas du json'));
        $this->assertSame([], \Abandons::fromState(['abandons' => 'x']));
        $this->assertSame(['x'], \Abandons::without(['x'], []));
        $this->assertNull(\Abandons::of(['id' => 'p'], ['diverId' => ['?']], ['p-' => 'oui']));
    }

    public function testParticipantsOnlyCountThoseWhoDived(): void
    {
        $rows = \DiveArchive::buildParticipants(self::PALS, self::STATE, ['dp_id' => 'z', 'dp_qual' => 'E3']);
        $this->assertSame(['z', 'a', 'c'], array_column($rows, 'diver_id'));
        $this->assertSame('guidee', $rows[1]['pal_type'], "le type reste celui de la palanquée prévue");
    }

    public function testFichePrintsWhoDidNotDive(): void
    {
        $html = $this->fiche('FR');
        $this->assertStringContainsString("N&#039;a pas plongé (10:03) : Masque &lt;cassé&gt;", $html);
        $this->assertStringContainsString("N&#039;a pas plongé (10:09)", $html);
        $this->assertSame(1, substr_count($html, 'non effectuée'));
        $this->assertStringContainsString('10:05 → 10:09', $html);
        $this->assertStringContainsString('PE20 × 1', $html);
        $this->assertStringNotContainsString('PA20 ×', $html);
        $this->assertSame(2, substr_count($html, '50 bar'), 'aucune pression par défaut pour un plongeur resté au sec');
    }

    public function testPolynesianSheetPrintsWhoDidNotDive(): void
    {
        $html = $this->fiche('PF');
        $this->assertStringContainsString('FEUILLE DE PALANQUÉE', $html);
        $this->assertSame(3, substr_count($html, "N&#039;a pas plongé ("));
        $this->assertSame(1, substr_count($html, 'non effectuée'));
    }

    private function fiche(string $pays): string
    {
        return \DivePdf::html([
            'id' => 'x', 'club_id' => 'c', 'answers' => (string)json_encode(['site_pays_code' => $pays]),
            'palanquees' => (string)json_encode(self::PALS), 'render_state' => (string)json_encode(self::STATE),
        ], 'fiche', ['jurisdiction' => $pays]);
    }
}
