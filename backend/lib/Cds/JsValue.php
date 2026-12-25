<?php
declare(strict_types=1);

/**
 * Valeurs reçues du client, lues comme le ferait le moteur JavaScript : la parité
 * des deux moteurs en dépend.
 */
final class JsValue
{
    /** Âge révolu à la date `$when` (anniversaire non passé → -1), sur dates calendaires. */
    public static function ageAt(?string $birthIso, ?DateTimeImmutable $when): ?int
    {
        if ($birthIso === null || $birthIso === '' || $when === null) return null;
        $b = self::parseCalendarDate($birthIso);
        if ($b === null) return null;
        $age = (int)$when->format('Y') - (int)$b->format('Y');
        $wm = (int)$when->format('n');
        $bm = (int)$b->format('n');
        if ($wm < $bm || ($wm === $bm && (int)$when->format('j') < (int)$b->format('j'))) $age -= 1;
        return $age;
    }

    /** Date de plongée (YYYY-MM-DDTHH:mm, heure locale) ; absente → maintenant ; invalide → null. */
    public static function parseDiveDate($raw): ?DateTimeImmutable
    {
        if (!self::truthy($raw)) return new DateTimeImmutable('now');
        if (!is_string($raw)) return null;
        try {
            return new DateTimeImmutable($raw);
        } catch (\Exception $e) {
            return null;
        }
    }

    /** Date calendaire (YYYY-MM-DD…) à minuit local ; invalide → null. */
    public static function parseCalendarDate(string $raw): ?DateTimeImmutable
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $raw, $p)) {
            if (!checkdate((int)$p[2], (int)$p[3], (int)$p[1])) return null;
            return new DateTimeImmutable(sprintf('%04d-%02d-%02d 00:00:00', $p[1], $p[2], $p[3]));
        }
        try {
            return (new DateTimeImmutable($raw))->setTime(0, 0);
        } catch (\Exception $e) {
            return null;
        }
    }

    /** Équivalent de Number(x) en JS (NaN si non numérique). */
    public static function num($v): float
    {
        if ($v === null || $v === false) return 0.0;
        if ($v === true) return 1.0;
        if (is_int($v) || is_float($v)) return (float)$v;
        if (is_string($v)) {
            $t = trim($v);
            if ($t === '') return 0.0;
            return is_numeric($t) ? (float)$t : NAN;
        }
        return NAN;
    }

    /** Affichage d'un nombre comme en JS (30 et non 30.0). */
    public static function fmt(float $n): string
    {
        if (is_finite($n) && floor($n) === $n && abs($n) < 1e15) return (string)(int)$n;
        return (string)$n;
    }

    /** Vérité « à la JS » (null, '', false, 0 → faux ; '0' → vrai). */
    public static function truthy($v): bool
    {
        return !($v === null || $v === false || $v === '' || $v === 0 || $v === 0.0);
    }

    public static function str($v): string
    {
        return is_string($v) ? $v : ((is_int($v) || is_float($v)) ? (string)$v : '');
    }

    public static function strOrNull($v): ?string
    {
        $s = self::str($v);
        return $s === '' ? null : $s;
    }

    public static function listOf($v): array
    {
        return is_array($v) ? array_values($v) : [];
    }
}
