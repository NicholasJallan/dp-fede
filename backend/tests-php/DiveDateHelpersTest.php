<?php
declare(strict_types=1);

namespace DpFede\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Couvre DiveDates::toMysql et DiveDates::fromMysql.
 *
 * Ces helpers sont la frontière entre :
 *  - le format ISO utilisé par le front (YYYY-MM-DDTHH:mm)
 *  - le format MySQL DATETIME (Y-m-d H:i:s).
 *
 * Toute régression ici casse silencieusement les dates plongée → priorité
 * haute pour la non-régression.
 */
final class DiveDateHelpersTest extends TestCase
{
    #[DataProvider('validIsoDates')]
    public function testParseIso(string $input, string $expectedMysql): void
    {
        $this->assertSame($expectedMysql, \DiveDates::toMysql($input));
    }

    public static function validIsoDates(): array
    {
        return [
            'ISO short'      => ['2026-06-12T08:30',     '2026-06-12 08:30:00'],
            'ISO with secs'  => ['2026-06-12T08:30:45',  '2026-06-12 08:30:45'],
            'space format'   => ['2026-06-12 08:30',     '2026-06-12 08:30:00'],
        ];
    }

    /**
     * Cas date-seule : DateTimeImmutable::createFromFormat ne reset PAS les
     * composantes non spécifiées (l'heure suit l'horloge système). Le front
     * n'envoie jamais ce format sur date_plongee, donc on documente juste
     * que la date est bien préservée.
     */
    public function testParseDateOnlyKeepsDate(): void
    {
        $result = \DiveDates::toMysql('2026-06-12');
        $this->assertNotNull($result);
        $this->assertStringStartsWith('2026-06-12 ', $result);
    }

    /** toISOString() côté front : converti dans le fuseau du serveur. */
    public function testParseIsoWithTimezone(): void
    {
        $prev = date_default_timezone_get();
        date_default_timezone_set('Europe/Paris');
        try {
            $this->assertSame('2026-06-12 08:30:00', \DiveDates::toMysql('2026-06-12T06:30:00.000Z'));
            $this->assertSame('2026-06-12 08:30:00', \DiveDates::toMysql('2026-06-12T08:30:00+02:00'));
        } finally {
            date_default_timezone_set($prev);
        }
    }

    public function testParseEmptyReturnsNull(): void
    {
        $this->assertNull(\DiveDates::toMysql(''));
        $this->assertNull(\DiveDates::toMysql('   '));
    }

    public function testParseGarbageReturnsNull(): void
    {
        $this->assertNull(\DiveDates::toMysql('not-a-date'));
        $this->assertNull(\DiveDates::toMysql('abc'));
    }

    /**
     * Régression connue : createFromFormat PHP est permissif et normalise
     * les composantes hors-bornes (mois 13 → mois 1 année suivante).
     * Documenté ici pour qu'un futur durcissement de DiveDates::toMysql
     * vienne aussi mettre à jour ce test.
     */
    public function testParseOverflowDateIsAcceptedByPhp(): void
    {
        // '2026-13-99' n'est PAS rejeté — PHP normalise vers ~ '2027-04-09'.
        // Si on durcit DiveDates::toMysql plus tard, ce test red-flaggue.
        $result = \DiveDates::toMysql('2026-13-99');
        $this->assertNotNull($result, 'PHP normalise hors-bornes — comportement actuel');
    }

    public function testNormalizeRoundTrip(): void
    {
        $iso  = '2026-06-12T08:30';
        $sql  = \DiveDates::toMysql($iso);
        $back = \DiveDates::fromMysql($sql);
        $this->assertSame($iso, $back);
    }

    public function testNormalizeNullReturnsNull(): void
    {
        $this->assertNull(\DiveDates::fromMysql(null));
    }

    public function testNormalizeMalformedSqlReturnedAsIs(): void
    {
        // Si la valeur DB est corrompue (jamais censé arriver), on la renvoie
        // telle quelle plutôt que de crash : front affichera '—'.
        $this->assertSame('garbage', \DiveDates::fromMysql('garbage'));
    }
}
