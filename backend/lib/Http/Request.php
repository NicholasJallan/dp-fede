<?php
declare(strict_types=1);

/** Requête aiguillée : paramètres d'adresse et utilisateur déjà contrôlé par le routeur. */
final readonly class Request
{
    /**
     * @param array<string,string> $params segments variables de l'adresse
     * @param array<string,mixed>  $query
     * @param array<string,mixed>  $user   ligne users (+ club_id, club_role si Access::Member), vide si Access::Anyone
     */
    public function __construct(
        public array $params = [],
        private array $query = [],
        public array $user = [],
    ) {
    }

    public function param(string $name): string
    {
        return $this->params[$name] ?? throw new LogicException("Paramètre de route inconnu : {$name}");
    }

    /** Paramètre d'URL ; null s'il est absent ou n'est pas une chaîne. */
    public function query(string $name): ?string
    {
        $value = $this->query[$name] ?? null;
        return is_string($value) ? $value : null;
    }

    public function userId(): int
    {
        return (int)($this->user['id'] ?? throw new LogicException('Route sans utilisateur'));
    }

    public function clubId(): string
    {
        return (string)($this->user['club_id'] ?? throw new LogicException('Route sans club courant'));
    }

    public function can(string $permission): bool
    {
        return Club::can($this->user['club_role'] ?? null, $permission);
    }

    /** @return array<string,mixed> */
    public function body(): array
    {
        return Json::body();
    }
}
