<?php
declare(strict_types=1);

/** Qui peut appeler une route. Par défaut : membre d'un club. */
enum Access
{
    /** Sans session (connexion, rapports CSP). */
    case Anyone;
    /** Compte connecté, sans club courant requis. */
    case User;
    /** Compte connecté, avec son club courant (créé au besoin). */
    case Member;
    case SuperAdmin;
}
