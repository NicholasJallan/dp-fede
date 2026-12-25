<?php
declare(strict_types=1);

namespace DpFede\Tests;

use Access;
use Club;
use CsrfCheck;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Route;
use Router;

/** Table des routes : adresses, droits et protection CSRF, tels que documentés. */
final class RouterTest extends TestCase
{
    private const UUID = '3f2c1a9e-8b7d-4c6a-9f10-2d3e4f5a6b7c';

    /** Méthode, adresse, accès, droit dans le club, contrôle CSRF. */
    private const EXPECTED = <<<'TXT'
        POST /api/auth/google Anyone - Origin
        GET /api/auth/me Anyone - None
        POST /api/auth/logout Anyone - TokenOrOrigin
        PATCH /api/auth/account Member - Token
        GET /api/account/export User - None
        DELETE /api/account User - Token
        GET /api/club Member club.read None
        PATCH /api/club Member club.manage Token
        DELETE /api/club Member club.manage Token
        GET /api/club/memberships Member - None
        POST /api/club/switch User - Token
        GET /api/club/alerts Member alerts.read None
        GET /api/club/stats Member stats.read None
        GET /api/club/drive Member club.read None
        POST /api/club/drive Member club.manage Token
        DELETE /api/club/drive Member club.manage Token
        POST /api/club/drive/retry Member club.manage Token
        GET /api/club/members Member members.read None
        PATCH /api/club/members/12 Member club.manage Token
        DELETE /api/club/members/12 Member - Token
        GET /api/club/join-requests Member club.manage None
        POST /api/club/join-requests/UUID/accept Member club.manage Token
        POST /api/club/join-requests/UUID/refuse Member club.manage Token
        GET /api/club/invitations Member club.manage None
        POST /api/club/invitations Member club.manage Token
        POST /api/club/invitations/preview User - Token
        POST /api/club/invitations/accept User - Token
        DELETE /api/club/invitations/UUID Member club.manage Token
        GET /api/clubs User - None
        POST /api/clubs User - Token
        GET /api/clubs/join-requests User - None
        DELETE /api/clubs/join-requests/UUID User - Token
        POST /api/clubs/UUID/join-requests User - Token
        GET /api/divers Member divers.read None
        POST /api/divers Member divers.write Token
        POST /api/divers/import Member divers.import Token
        GET /api/divers/UUID Member divers.read None
        PUT /api/divers/UUID Member divers.write Token
        DELETE /api/divers/UUID Member divers.write Token
        GET /api/sites Member sites.read None
        POST /api/sites Member sites.write Token
        GET /api/sites/UUID Member sites.read None
        PUT /api/sites/UUID Member sites.write Token
        DELETE /api/sites/UUID Member sites.write Token
        GET /api/dives Member dives.read None
        POST /api/dives Member dives.write Token
        GET /api/dives/day-load Member dives.read None
        GET /api/dives/UUID Member dives.read None
        PATCH /api/dives/UUID Member dives.write Token
        DELETE /api/dives/UUID Member dives.write Token
        GET /api/dives/UUID/documents Member documents.read None
        POST /api/dives/UUID/documents Member documents.generate Token
        GET /api/dives/UUID/documents/fiche Member documents.read None
        POST /api/pdf/fiche Member documents.read Token
        GET /api/sync/state Member - None
        GET /api/proxy/maree Member - None
        GET /api/users SuperAdmin - None
        GET /api/users/stats SuperAdmin - None
        PATCH /api/users/12/role SuperAdmin - Token
        DELETE /api/users/12 SuperAdmin - Token
        POST /api/csp/report Anyone - None
        TXT;

    private static function router(): Router
    {
        return require __DIR__ . '/../routes.php';
    }

    /** @return iterable<string, array{string, string, string, string, string}> */
    public static function expectedRoutes(): iterable
    {
        foreach (explode("\n", str_replace('UUID', self::UUID, self::EXPECTED)) as $line) {
            [$method, $path, $access, $permission, $csrf] = explode(' ', trim($line));
            yield "{$method} {$path}" => [$method, $path, $access, $permission, $csrf];
        }
    }

    #[DataProvider('expectedRoutes')]
    public function testRouteDeclaresItsControls(string $method, string $path, string $access, string $permission, string $csrf): void
    {
        $found = self::router()->find($method, $path);
        $this->assertNotNull($found, 'route introuvable');
        [$route] = $found;
        $this->assertSame([$access, $permission, $csrf], [$route->access->name, $route->permission ?? '-', $route->csrf->name]);
    }

    public function testTableHasNoUnlistedNorDuplicateRoute(): void
    {
        $routes = self::router()->routes;
        $keys   = array_map(static fn (Route $r): string => "{$r->method} {$r->pattern}", $routes);
        $this->assertSame($keys, array_values(array_unique($keys)));
        $this->assertCount(count($routes), iterator_to_array(self::expectedRoutes()));
    }

    /** Une adresse fixe déclarée après une adresse à paramètre ne serait jamais atteinte. */
    public function testEveryRouteIsReachable(): void
    {
        $router = self::router();
        foreach ($router->routes as $route) {
            $path = strtr($route->pattern, [
                '{id:uuid}' => self::UUID, '{id:int}' => '7', '{userId:int}' => '7', '{id}' => 'abc', '{type:word}' => 'fiche',
            ]);
            $this->assertStringNotContainsString('{', $path);
            $this->assertSame($route, $router->find($route->method, $path)[0] ?? null, "{$route->method} {$route->pattern}");
        }
    }

    public function testEveryWriteIsProtectedAndEveryRightExists(): void
    {
        foreach (self::router()->routes as $route) {
            $name = "{$route->method} {$route->pattern}";
            if ($route->method !== 'GET' && $route->pattern !== '/api/csp/report') {
                $this->assertNotSame(CsrfCheck::None, $route->csrf, "{$name} : écriture sans contrôle CSRF");
            }
            if ($route->permission !== null) $this->assertArrayHasKey($route->permission, Club::PERMISSIONS, $name);
        }
    }

    public function testParametersAreExtractedAndTyped(): void
    {
        $router = self::router();
        $this->assertSame(['id' => 'abc', 'type' => 'checklist'], $router->find('GET', '/api/dives/abc/documents/checklist')[1] ?? null);
        $this->assertSame(['userId' => '42'], $router->find('PATCH', '/api/club/members/42')[1] ?? null);
    }

    #[DataProvider('unknownAddresses')]
    public function testUnknownAddressesAreRefused(string $method, string $path): void
    {
        $this->assertNull(self::router()->find($method, $path));
    }

    /** @return list<array{string, string}> */
    public static function unknownAddresses(): array
    {
        return [
            ['GET', '/'], ['GET', '/api/inconnu'], ['GET', '/api/dives/'], ['GET', '/api/dives/a/b'],
            ['PUT', '/api/dives/abc'], ['PATCH', '/api/club/members/12a'], ['DELETE', '/api/club/members/-1'],
            ['DELETE', '/api/club/invitations/pas-un-uuid'], ['GET', '/api/dives/abc/documents/FICHE'],
            ['POST', '/api/club/join-requests/' . self::UUID . '/supprimer'], ['POST', '/api/dives/abc/documents/fiche'],
        ];
    }

    public function testAClubRightRequiresAClubMember(): void
    {
        $this->expectException(\LogicException::class);
        Route::get('/api/x', static function (): void {}, 'dives.read', Access::User);
    }
}
