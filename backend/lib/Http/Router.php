<?php
declare(strict_types=1);

/**
 * Aiguillage de l'API : première route correspondante, contrôles dans l'ordre
 * CSRF → session → droit dans le club, puis traitement.
 */
final readonly class Router
{
    /** @param list<Route> $routes */
    public function __construct(public array $routes)
    {
    }

    /** @return array{Route, array<string,string>}|null */
    public function find(string $method, string $path): ?array
    {
        foreach ($this->routes as $route) {
            $params = $route->match($method, $path);
            if ($params !== null) return [$route, $params];
        }
        return null;
    }

    /** @param array<string,mixed> $query */
    public function dispatch(string $method, string $path, array $query): void
    {
        $found = $this->find($method, $path);
        if ($found === null) return;
        [$route, $params] = $found;

        $route->csrf->verify();
        $user = match ($route->access) {
            Access::Anyone     => [],
            Access::User       => Auth::requireUser(),
            Access::Member     => Auth::require(),
            Access::SuperAdmin => Auth::requireSuperAdmin(),
        };
        if ($route->permission !== null) Club::requirePermission($user, $route->permission);

        ($route->handler)(new Request($params, $query, $user));
    }
}
