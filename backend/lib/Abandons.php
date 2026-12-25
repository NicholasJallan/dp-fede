<?php
declare(strict_types=1);

/**
 * Plongeurs qui n'ont pas plongé (render_state.abandons) : restés à bord, ou
 * revenus aussitôt après le départ. Ils restent sur la fiche (A322-72) mais ne
 * comptent ni dans les règles, ni dans les statistiques, ni dans le quota du
 * jour. Portage de src/domain/abandons.ts, cas communs : tests/fixtures/abandons.json.
 */
final class Abandons
{
    private const MOTIF_MAX = 200;

    /** @return array<string, mixed> renoncements par membre, clé « palanquée-plongeur » */
    public static function fromState(mixed $renderState): array
    {
        if (is_string($renderState)) $renderState = json_decode($renderState, true);
        $abandons = is_array($renderState) ? ($renderState['abandons'] ?? null) : null;
        return is_array($abandons) ? $abandons : [];
    }

    /** @return array{heure: string, motif: string}|null */
    public static function of(array $pal, array $membre, array $abandons): ?array
    {
        $abandon = $abandons[self::memberKey($pal, $membre)] ?? null;
        if (!is_array($abandon)) return null;
        return [
            'heure' => mb_substr(PdfRender::toText($abandon['heure'] ?? ''), 0, 5),
            'motif' => mb_substr(trim(PdfRender::toText($abandon['motif'] ?? '')), 0, self::MOTIF_MAX),
        ];
    }

    /** @return list<array<string, mixed>> membres ayant plongé */
    public static function activeMembers(array $pal, array $abandons): array
    {
        return array_values(array_filter(
            self::members($pal),
            static fn(array $m): bool => self::of($pal, $m, $abandons) === null
        ));
    }

    public static function isPalAbandoned(array $pal, array $abandons): bool
    {
        return self::members($pal) !== [] && self::activeMembers($pal, $abandons) === [];
    }

    /** Heure du dernier renoncement d'une palanquée qui n'a pas plongé. */
    public static function palHeure(array $pal, array $abandons): ?string
    {
        if (!self::isPalAbandoned($pal, $abandons)) return null;
        return max(array_map(static fn(array $m): string => self::of($pal, $m, $abandons)['heure'] ?? '', self::members($pal)));
    }

    /**
     * Composition réelle, à contrôler par les règles ; l'ordre (P1, P2…) est gardé.
     * @return list<mixed>
     */
    public static function without(array $palanquees, array $abandons): array
    {
        return array_map(
            static fn(mixed $p): mixed => is_array($p) ? ['membres' => self::activeMembers($p, $abandons)] + $p : $p,
            array_values($palanquees)
        );
    }

    /** Mention de la fiche, en texte brut (à échapper par l'appelant). @param array{heure: string, motif: string} $abandon */
    public static function label(array $abandon): string
    {
        return "N'a pas plongé ({$abandon['heure']})" . ($abandon['motif'] !== '' ? " : {$abandon['motif']}" : '');
    }

    private static function memberKey(array $pal, array $membre): string
    {
        $id = PdfRender::toText($membre['diverId'] ?? '') ?: PdfRender::toText($membre['id'] ?? '');
        return PdfRender::toText($pal['id'] ?? '') . '-' . $id;
    }

    /** @return list<array<string, mixed>> */
    private static function members(array $pal): array
    {
        return array_values(array_filter(is_array($pal['membres'] ?? null) ? $pal['membres'] : [], is_array(...)));
    }
}
