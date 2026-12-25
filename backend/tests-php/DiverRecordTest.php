<?php
declare(strict_types=1);

namespace DpFede\Tests;

use DiverRecord;
use PHPUnit\Framework\TestCase;
use Validate;

/** Fiche plongeur : colonnes écrites et relecture, ancien format compris. */
final class DiverRecordTest extends TestCase
{
    public function testColumnsKeepKnownQualificationsAndReadBack(): void
    {
        $body = [
            'nom' => 'Roux', 'prenom' => 'Marc', 'niveau_plongeur' => 'N3', 'niveau_encadrant' => 'E2',
            'nitrox' => ['PN', 'INCONNU'], 'recycleurs' => ['Xccr', 'Autre', 'Faux'], 'diplome_pro' => 'DEJEPS', 'rifap' => true,
        ];
        $row = DiverRecord::columns($body, new Validate($body));
        $this->assertSame('E2', $row['niveau']);
        $this->assertArrayNotHasKey('licence_fin', $row, 'champ absent du corps : jamais effacé');
        $read = DiverRecord::decode($row + ['deleted_at' => null]);
        $this->assertSame([['PN'], ['Xccr', 'Autre'], 'DEJEPS', true, false], [
            $read['nitrox'], $read['recycleurs'], $read['diplome_pro'], $read['rifap'], $read['deleted'],
        ]);
    }

    public function testUnknownDiplomaIsNotStored(): void
    {
        $body = ['nom' => 'A', 'prenom' => 'B', 'diplome_pro' => 'INVENTE'];
        $this->assertNull(DiverRecord::decode(DiverRecord::columns($body, new Validate($body)))['diplome_pro']);
    }

    public function testLegacyFlatQualificationsAreStillRead(): void
    {
        $read = DiverRecord::decode(['qualifs' => '["PN-C","PTH-70","RIFAP"]', 'deleted_at' => '2026-01-01 00:00:00']);
        $this->assertSame([['PN-C'], ['PTH-70'], true, true], [$read['nitrox'], $read['trimix'], $read['rifap'], $read['deleted']]);
    }
}
