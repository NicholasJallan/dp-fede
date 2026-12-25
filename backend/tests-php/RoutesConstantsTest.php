<?php
declare(strict_types=1);

namespace DpFede\Tests;

use PHPUnit\Framework\TestCase;

/**
 * Une constante `const X = …;` hors classe n'existe qu'une fois sa ligne
 * exécutée : déclarée dans un ancien fichier de route après un traitement, elle
 * a fait répondre 500 à PATCH /api/dives/:id en production. Le code chargé par
 * la classmap ne doit déclarer que des classes, avec leurs constantes.
 */
final class RoutesConstantsTest extends TestCase
{
    private const DIR = __DIR__ . '/..';

    public function testNoGlobalConstantNorFunctionOutsideClasses(): void
    {
        $files = [self::DIR . '/routes.php', ...glob(self::DIR . '/lib/*.php'), ...glob(self::DIR . '/lib/*/*.php')];
        $this->assertGreaterThan(50, count($files));
        $offenders = [];
        foreach ($files as $file) {
            if (preg_match_all('/^(?:const|function)\s+(\w+)/m', (string)file_get_contents($file), $m)) {
                $offenders[basename($file)] = $m[1];
            }
        }
        $this->assertSame([], $offenders);
    }
}
