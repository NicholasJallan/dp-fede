<?php
declare(strict_types=1);

namespace DpFede\Tests;

use PHPUnit\Framework\TestCase;
use ShomTides;

/** Lecture des réponses du SHOM (sans réseau). */
final class ShomTidesTest extends TestCase
{
    private const HARBORS = [
        ['properties' => ['cst' => 'BREST', 'toponyme' => 'Brest', 'lat' => 48.38, 'lon' => -4.49, 'ut' => 1, 'nota' => 0]],
        ['properties' => ['cst' => 'SANS_MAREE', 'lat' => 43.30, 'lon' => 5.37, 'ut' => 1, 'nota' => 6]],
        ['properties' => ['cst' => 'SANS_HEURE', 'lat' => 47.70, 'lon' => -3.35]],
        ['properties' => ['cst' => 'ST_MALO', 'lat' => 48.64, 'lon' => -2.03, 'ut' => 1]],
    ];

    public function testNearestHarborIgnoresThoseWithoutPredictions(): void
    {
        $this->assertSame('BREST', ShomTides::nearestHarbor(self::HARBORS, 47.7, -3.4)['cst'] ?? null);
        $this->assertSame('ST_MALO', ShomTides::nearestHarbor(self::HARBORS, 48.6, -2.0)['cst'] ?? null);
        $this->assertNull(ShomTides::nearestHarbor([], 48.6, -2.0));
    }

    public function testFormatKeepsHighAndLowTidesOnly(): void
    {
        $this->assertSame('PM 05h10 coef 70 (6.2m) · BM 11h31 (1.9m)', ShomTides::format([
            ['tide.high', '05:10', '6.20', '70'],
            ['tide.low', '11:31', '1.92', '---'],
            ['tide.none', '--:--', '---', '---'],
            ['tide.high', '--:--', '5.0', '60'],
            'illisible',
        ]));
        $this->assertSame('', ShomTides::format([]));
    }
}
