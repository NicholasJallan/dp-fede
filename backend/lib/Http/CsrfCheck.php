<?php
declare(strict_types=1);

/** Contrôle CSRF d'une route. Toute écriture exige le jeton, sauf mention contraire. */
enum CsrfCheck
{
    case None;
    /** Jeton double-submit. */
    case Token;
    /** Origin / Referer de l'application (connexion : pas encore de jeton). */
    case Origin;
    /** Jeton ou Origin : un cookie perdu ne doit pas empêcher la déconnexion. */
    case TokenOrOrigin;

    public function verify(): void
    {
        match ($this) {
            self::None          => null,
            self::Token         => Csrf::verify(),
            self::Origin        => Csrf::verifyOrigin(),
            self::TokenOrOrigin => Csrf::verifyForLogout(),
        };
    }
}
