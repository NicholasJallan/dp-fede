<?php
declare(strict_types=1);

/**
 * Une route de l'API : méthode, adresse et contrôles d'accès.
 *
 * Segments variables : {id} (texte), {id:int}, {id:uuid}, {type:word}.
 */
final readonly class Route
{
    /** @var list<string> */
    private array $segments;

    /** @param Closure(Request): void $handler */
    private function __construct(
        public string $method,
        public string $pattern,
        public Closure $handler,
        public ?string $permission,
        public Access $access,
        public CsrfCheck $csrf,
    ) {
        if ($permission !== null && $access !== Access::Member) {
            throw new LogicException("{$method} {$pattern} : un droit de club suppose Access::Member");
        }
        $this->segments = explode('/', $pattern);
    }

    /** @param Closure(Request): void $handler */
    public static function get(string $pattern, Closure $handler, ?string $permission = null, Access $access = Access::Member): self
    {
        return new self('GET', $pattern, $handler, $permission, $access, CsrfCheck::None);
    }

    /** @param Closure(Request): void $handler */
    public static function write(
        string $method,
        string $pattern,
        Closure $handler,
        ?string $permission = null,
        Access $access = Access::Member,
        CsrfCheck $csrf = CsrfCheck::Token,
    ): self {
        return new self($method, $pattern, $handler, $permission, $access, $csrf);
    }

    /** @return array<string,string>|null paramètres d'adresse, null si la route ne correspond pas */
    public function match(string $method, string $path): ?array
    {
        $values = explode('/', $path);
        if ($method !== $this->method || count($values) !== count($this->segments)) return null;
        $params = [];
        foreach ($this->segments as $i => $segment) {
            if (!str_starts_with($segment, '{')) {
                if ($segment !== $values[$i]) return null;
                continue;
            }
            [$name, $type] = explode(':', trim($segment, '{}')) + [1 => 'text'];
            if (!self::accepts($type, $values[$i])) return null;
            $params[$name] = $values[$i];
        }
        return $params;
    }

    private static function accepts(string $type, string $value): bool
    {
        return match ($type) {
            'text'  => $value !== '',
            'int'   => ctype_digit($value),
            'word'  => $value !== '' && ctype_lower($value),
            'uuid'  => preg_match('/\A[0-9a-fA-F-]{36}\z/', $value) === 1,
            default => throw new LogicException("Type de segment inconnu : {$type}"),
        };
    }
}
