<?php
declare(strict_types=1);

/** Contexte d'une palanquée partagé par tous les contrôles : membres, mode, gaz, encadrant. */
final class PalContext
{
    public static function resolveMembres(array $pal, array $diversById): array
    {
        $out = [];
        foreach (JsValue::listOf($pal['membres'] ?? null) as $m) {
            if (!is_array($m)) continue;
            if (JsValue::truthy($m['_bapteme'] ?? null)) {
                $m['diver'] = null;
            } else {
                $key = JsValue::str($m['diverId'] ?? null);
                $d   = $diversById[$key] ?? null;
                if (!is_array($d)) continue;
                $m['diver'] = $d;
            }
            $m['_idx'] = count($out); // identité stable (équivalent de !== en JS)
            $out[] = $m;
        }
        return $out;
    }

    public static function buildContext(array $pal, array $membres, array $answers, ?array $dp): array
    {
        $profMax    = JsValue::num($pal['profMax'] ?? null);
        $profMax    = is_nan($profMax) ? 0.0 : $profMax;
        $mode       = Aptitudes::derivePalMode($pal);
        $candidates = array_values(array_filter($membres, function ($m) {
            return Aptitudes::isEncadrantRole(PalMember::aptOf($m));
        }));
        $encadrant  = self::pickEncadrant($candidates, $mode);
        $encIdx     = $encadrant === null ? null : $encadrant['_idx'];
        $gas        = self::gasOf($pal);
        return [
            'pal'       => $pal,
            'answers'   => $answers,
            'dp'        => $dp,
            'membres'   => $membres,
            'profMax'   => $profMax,
            'mode'      => $mode,
            'gas'       => $gas,
            // III-17 b / III-18 b : au nitrox et au trimix, l'élève justifie déjà
            // l'aptitude PE de l'espace — pas de « formation vers » l'espace supérieur.
            'bonusMode' => ($mode === 'enseignement' && !$gas['nitrox'] && !$gas['trimix']) ? 'enseignement' : 'exploration',
            'bassin'    => Aptitudes::isBassinDerogation($answers, $profMax),
            'encadrant' => $encadrant,
            'extras'    => array_values(array_filter($candidates, function ($m) use ($encIdx) {
                return $m['_idx'] !== $encIdx;
            })),
            'encadres'  => array_values(array_filter($membres, function ($m) {
                return !Aptitudes::isEncadrantRole(PalMember::aptOf($m));
            })),
            'date'      => JsValue::parseDiveDate($answers['date'] ?? null),
        ];
    }

    private static function gasOf(array $pal): array
    {
        $list     = JsValue::listOf($pal['melanges'] ?? null);
        $nx40     = in_array('Nx ≤ 40%', $list, true);
        $nx40plus = in_array('Nx > 40%', $list, true);
        $trimix   = in_array('Tx', $list, true);
        // Nx > 40 % avec un autre gaz = gaz de décompression (pas de MOD).
        $decoNitrox = $nx40plus && (in_array('Air', $list, true) || $nx40 || $trimix);
        return [
            'list'         => $list,
            'nitrox'       => $nx40 || $nx40plus,
            'trimix'       => $trimix,
            'nx40plus'     => $nx40plus,
            'air'          => in_array('Air', $list, true) || count($list) === 0,
            'bottomNitrox' => !$trimix && ($nx40 || ($nx40plus && !$decoNitrox)),
            'bottomO2Max'  => $nx40plus && !$decoNitrox ? 100 : 40,
            'decoNitrox'   => $decoNitrox,
        ];
    }

    /** Encadrant de la palanquée : le plus qualifié pour le mode (1er en cas d'égalité). */
    private static function pickEncadrant(array $candidates, string $mode): ?array
    {
        $score = function (array $m) use ($mode): float {
            if ($mode === 'enseignement') return (float)PalMember::personRank($m);
            return max((float)PalMember::personRank($m), PalMember::isGpQualified($m) ? 2.5 : 0.0);
        };
        $best = null;
        foreach ($candidates as $m) {
            if ($mode === 'enseignement' && !in_array(PalMember::aptOf($m), CdsTables::ENS_LEVELS, true)) continue;
            if ($best === null || $score($m) > $score($best)) $best = $m;
        }
        return $best;
    }
}
