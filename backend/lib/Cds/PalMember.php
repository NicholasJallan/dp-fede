<?php
declare(strict_types=1);

/** Lecture d'un membre de palanquée : rôle, identité, qualification de la personne. */
final class PalMember
{
    /** Affichage canonique du nom d'un plongeur. */
    public static function diverFullName(?array $d): string
    {
        $prenom = JsValue::str($d['prenom'] ?? null);
        $nom    = mb_strtoupper(JsValue::str($d['nom'] ?? null), 'UTF-8');
        return trim($prenom . ' ' . $nom);
    }

    /** Niveau d'enseignement de la PERSONNE (rôle choisi ou brevet détenu). */
    public static function personRank(array $m): int
    {
        $ne = is_array($m['diver'] ?? null) ? JsValue::str($m['diver']['niveau_encadrant'] ?? null) : '';
        return max(Aptitudes::ensRank(self::aptOf($m)), Aptitudes::ensRank($ne));
    }

    public static function isBapteme(array $m): bool
    {
        return JsValue::truthy($m['_bapteme'] ?? null);
    }

    public static function memberName(array $m): string
    {
        return self::isBapteme($m) ? self::diverFullName($m) : self::diverFullName($m['diver'] ?? null);
    }

    public static function memberId(array $m): string
    {
        if (self::isBapteme($m)) return JsValue::truthy($m['id'] ?? null) ? (string)$m['id'] : '';
        if (JsValue::truthy($m['diverId'] ?? null)) return (string)$m['diverId'];
        return JsValue::truthy($m['id'] ?? null) ? (string)$m['id'] : '';
    }

    /** @return string[] */
    public static function ids(array $membres): array
    {
        return array_values(array_map([self::class, 'memberId'], $membres));
    }

    public static function isDebutant(array $m): bool
    {
        if (self::isBapteme($m) || !is_array($m['diver'] ?? null)) return false;
        return !JsValue::truthy($m['diver']['niveau_plongeur'] ?? null) && !JsValue::truthy($m['diver']['niveau_encadrant'] ?? null);
    }

    /** GP ou P4 au minimum (III-15 b : un E-2 est initiateur ET guide de palanquée ; un P5 suppose le P4). */
    public static function isGpQualified(array $m): bool
    {
        if (in_array(self::aptOf($m), ['GP', 'E2', 'E3', 'E4'], true)) return true;
        $d = is_array($m['diver'] ?? null) ? $m['diver'] : [];
        return in_array(JsValue::str($d['niveau_encadrant'] ?? null), ['N4', 'N5', 'E2', 'E3', 'E4'], true)
            || in_array('GP', JsValue::listOf($d['aptitudes_sup'] ?? null), true);
    }

    public static function aptOf($m): string
    {
        return is_array($m) ? JsValue::str($m['aptitude'] ?? null) : '';
    }

    /** @return string[] */
    public static function aptitudesOf(array $membres): array
    {
        return array_map([self::class, 'aptOf'], $membres);
    }
}
