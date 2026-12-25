<?php
declare(strict_types=1);

/**
 * Aptitudes des plongeurs, profondeurs associées, type et mode de palanquée.
 * Portage de src/domain/aptitudes.ts, milieu.ts et pal-helpers.ts.
 */
final class Aptitudes
{
    private const APT_MAX_DEPTH = [
        'Baptême' => 6,
        'PE12' => 12, 'PE20' => 20, 'PE40' => 40, 'PE60' => 60,
        'PA12' => 12, 'PA20' => 20, 'PA40' => 40, 'PA60' => 60,
        'GP'   => 40,
        'E1'   => 6,  'E2' => 20, 'E3' => 40, 'E4' => 60,
        'PTH70' => 70, 'PTH120' => 120,
    ];

    private const APT_ORDER = [
        'Baptême', 'PE12', 'PE20', 'PE40', 'PE60', 'PA12', 'PA20', 'PA40', 'PA60',
        'PTH70', 'PTH120', 'GP', 'E1', 'E2', 'E3', 'E4',
    ];

    /** Normalise en 'mer' | 'lac' | 'piscine' | 'fosse' (insensible à la casse). */
    public static function getMilieuType(?string $milieu): string
    {
        if ($milieu === null || $milieu === '') return 'mer';
        $m = mb_strtolower($milieu, 'UTF-8');
        if (strpos($m, 'lac') !== false || strpos($m, 'carrière') !== false || strpos($m, 'carriere') !== false) return 'lac';
        if (strpos($m, 'piscine') !== false) return 'piscine';
        if (strpos($m, 'fosse') !== false) return 'fosse';
        return 'mer';
    }

    /** Profondeur max (m) associée à une aptitude ; inconnue → 0. */
    public static function aptitudeMaxDepth(string $aptitude): int
    {
        return self::APT_MAX_DEPTH[$aptitude] ?? 0;
    }

    /**
     * Type de palanquée : 'bapteme' | 'formation' | 'guidee' | 'exploration'.
     * @param array       $membres liste de membres { aptitude }
     * @param string|null $mode    choix du DP (pal.mode)
     */
    public static function getPalType(array $membres, ?string $mode = null): string
    {
        $apts = PalMember::aptitudesOf($membres);
        if (in_array('Baptême', $apts, true)) return 'bapteme';
        $effective = self::derivePalMode(['membres' => $membres, 'mode' => $mode]);
        if ($effective === 'enseignement') return 'formation';
        foreach ($apts as $a) {
            if ($a === 'GP' || in_array($a, CdsTables::ENS_LEVELS, true)) return 'guidee';
        }
        return 'exploration';
    }

    /**
     * Profondeur max qu'un DP peut diriger pour un type de palanquée
     * (III-15 a, A322-76, A322-98). 0 = type interdit pour ce DP.
     */
    public static function getDpMaxDepth(string $palType, ?array $dp): int
    {
        $ne = JsValue::str($dp['niveau_encadrant'] ?? null);
        $q  = CdsTables::DP_QUALIF[$ne] ?? null;
        if ($q === null) return 0;
        $isTraining = ($palType === 'formation' || $palType === 'bapteme');
        if ($isTraining && !$q['enseignement']) return 0;
        if (!$q['naturel']) return CdsTables::LIMIT_BASSIN_DEROGATION_MAX;
        $air = ($isTraining ? $q['airEnseignement'] : null) ?? CdsTables::LIMIT_AIR_MAX;
        $hasPth120 = in_array('PTH-120', JsValue::listOf($dp['trimix'] ?? null), true);
        if ($q['trimix'] === null || !$hasPth120) return $air;
        return max($air, $q['trimix'][$isTraining ? 'enseignement' : 'exploration']);
    }

    /**
     * Aptitudes visées en cours de formation (III-16 a) — uniquement en
     * enseignement, selon l'enseignant présent (E3 : 0-40 m, E4 : 0-60 m).
     */
    public static function getFormationBonusAptitudes(?array $diver, ?string $maxEnsLevel, ?string $mode = null): array
    {
        if (!$diver || !$maxEnsLevel || $mode === 'exploration') return [];
        $np  = JsValue::str($diver['niveau_plongeur'] ?? null);
        $ne  = JsValue::str($diver['niveau_encadrant'] ?? null);
        $sup = JsValue::listOf($diver['aptitudes_sup'] ?? null);
        if ($ne !== '') return [];
        if ($np === 'N1' && in_array($maxEnsLevel, ['E3', 'E4'], true)) {
            return in_array('PA20', $sup, true) ? ['PE40', 'PA40'] : ['PE40'];
        }
        if ($np === 'N2' && $maxEnsLevel === 'E4') {
            return in_array('PA40', $sup, true) ? ['PE60', 'PA60'] : ['PE60'];
        }
        return [];
    }

    /**
     * Aptitudes disponibles pour un plongeur, dans l'ordre canonique.
     * @param array|null $palContext ['maxEnsLevel' => ?string, 'mode' => ?string]
     */
    public static function getDiverAptitudes(array $diver, bool $isExploration = false, ?array $palContext = null): array
    {
        $np     = JsValue::str($diver['niveau_plongeur'] ?? null);
        $ne     = JsValue::str($diver['niveau_encadrant'] ?? null);
        $trimix = JsValue::listOf($diver['trimix'] ?? null);
        $sup    = JsValue::listOf($diver['aptitudes_sup'] ?? null);
        $maxEns = isset($palContext['maxEnsLevel']) && $palContext['maxEnsLevel'] !== '' ? (string)$palContext['maxEnsLevel'] : null;
        $mode   = isset($palContext['mode']) ? (string)$palContext['mode'] : null;

        // Licencié débutant : baptême, ou formation vers PE-12 / PE-20 (III-16 a).
        if ($np === '' && $ne === '') return ['Baptême', 'PE12', 'PE20'];

        $apts = [];
        if ($np === 'N1') {
            $apts[] = 'PE20';
            if (in_array('PA12', $sup, true)) $apts[] = 'PA12';
            if (in_array('PA20', $sup, true)) $apts[] = 'PA20';
        }
        if ($np === 'N2') {
            array_push($apts, 'PE20', 'PE40', 'PA12', 'PA20');
            if (in_array('PA40', $sup, true)) $apts[] = 'PA40';
        }
        if ($np === 'N3') {
            array_push($apts, 'PE20', 'PE40', 'PE60', 'PA12', 'PA20', 'PA40', 'PA60');
        }

        // Encadrants : aptitudes plongeur N3 + rôle encadrant. Exception : un E1
        // (initiateur) peut n'être que N2 — ses aptitudes plongeur suivent alors
        // son niveau plongeur (III-14 b, A322-89), N2 par défaut.
        if ($ne === 'E1' && $np !== 'N3') {
            array_push($apts, 'PE20', 'PE40', 'PA12', 'PA20');
            if (in_array('PA40', $sup, true)) $apts[] = 'PA40';
        } elseif ($ne !== '') {
            array_push($apts, 'PE20', 'PE40', 'PE60', 'PA12', 'PA20', 'PA40', 'PA60');
        }
        if ($ne !== '') {
            if ($ne === 'N4' || $ne === 'N5') {
                $apts[] = 'GP'; // le P5 suppose le P4
            } elseif ($ne === 'E1') {
                if (in_array('GP', $sup, true)) $apts[] = 'GP';
                $apts[] = $ne;
            } elseif (in_array($ne, ['E2', 'E3', 'E4'], true)) {
                // III-15 b : E-2 = initiateur ET guide de palanquée.
                $apts[] = 'GP';
                $apts[] = $ne;
            }
        }

        if (in_array('PTH-70', $trimix, true) || in_array('PTH-120', $trimix, true)) $apts[] = 'PTH70';
        if (in_array('PTH-120', $trimix, true)) $apts[] = 'PTH120';

        foreach (self::getFormationBonusAptitudes($diver, $maxEns, $mode) as $a) {
            $apts[] = $a;
        }

        return array_values(array_filter(self::APT_ORDER, function ($a) use ($apts) {
            return in_array($a, $apts, true);
        }));
    }

    /** Niveau enseignant le plus élevé parmi les membres ('E1'..'E4' ou null). */
    public static function getMaxEnsLevel(array $membres): ?string
    {
        $maxIdx = -1;
        foreach ($membres as $m) {
            $idx = array_search(PalMember::aptOf($m), CdsTables::ENS_LEVELS, true);
            if ($idx !== false && $idx > $maxIdx) $maxIdx = $idx;
        }
        return $maxIdx >= 0 ? CdsTables::ENS_LEVELS[$maxIdx] : null;
    }

    /** PE12/PE20/PE40/PE60 → nombre, sinon null. */
    public static function peLevel(string $apt): ?int
    {
        return preg_match('/^PE(\d+)$/', $apt, $m) ? (int)$m[1] : null;
    }

    /** PA12/PA20/PA40/PA60 → nombre, sinon null. */
    public static function paLevel(string $apt): ?int
    {
        return preg_match('/^PA(\d+)$/', $apt, $m) ? (int)$m[1] : null;
    }

    /** Vrai si le plongeur justifie au moins la qualification mélange `$req`. */
    public static function hasGasQual(?array $diver, string $req): bool
    {
        return self::gasQualRank($diver) >= (CdsTables::GAS_QUAL_RANK[$req] ?? PHP_INT_MAX);
    }

    /**
     * Mode de la palanquée : 'enseignement' ou 'exploration' (A322-75).
     * Baptême → enseignement ; sinon choix explicite du DP ; sinon présence
     * d'un enseignant → enseignement.
     */
    public static function derivePalMode(array $pal): string
    {
        $apts = PalMember::aptitudesOf(JsValue::listOf($pal['membres'] ?? null));
        if (in_array('Baptême', $apts, true)) return 'enseignement';
        $mode = $pal['mode'] ?? null;
        if ($mode === 'enseignement' || $mode === 'exploration') return $mode;
        return array_intersect($apts, CdsTables::ENS_LEVELS) ? 'enseignement' : 'exploration';
    }

    /** A322-98 : piscine ou fosse dont la profondeur n'excède pas 6 m. */
    public static function isBassinDerogation(array $answers, float $profMax): bool
    {
        $type = self::getMilieuType(JsValue::strOrNull($answers['milieu'] ?? null));
        if ($type !== 'piscine' && $type !== 'fosse') return false;
        $siteMax = JsValue::num($answers['site_prof_max'] ?? null);
        if ($siteMax > 0) return $siteMax <= CdsTables::LIMIT_BASSIN_DEROGATION_MAX;
        // Profondeur inconnue : fosse présumée > 6 m ; piscine ≤ 6 m si la plongée l'est.
        return $type === 'piscine' && $profMax <= CdsTables::LIMIT_BASSIN_DEROGATION_MAX;
    }

    public static function airLevel(string $apt): int
    {
        if ($apt === 'PTH70' || $apt === 'PTH120') return 60;
        $pe = self::peLevel($apt);
        if ($pe !== null) return $pe;
        $pa = self::paLevel($apt);
        return $pa !== null ? $pa : 0;
    }

    public static function isEncadrantRole(string $apt): bool
    {
        return $apt === 'GP' || in_array($apt, CdsTables::ENS_LEVELS, true);
    }

    public static function ensRank(string $apt): int
    {
        return CdsTables::ENS_RANK[$apt] ?? 0;
    }

    private static function gasQualRank(?array $diver): int
    {
        if ($diver === null) return 0;
        $quals = array_merge(JsValue::listOf($diver['nitrox'] ?? null), JsValue::listOf($diver['trimix'] ?? null));
        $max = 0;
        foreach ($quals as $q) {
            $max = max($max, is_string($q) ? (CdsTables::GAS_QUAL_RANK[$q] ?? 0) : 0);
        }
        return $max;
    }
}
