<?php
declare(strict_types=1);

/**
 * Tableaux du Code du sport (annexes III-15 a à III-18 c) et limites associées.
 * Portage de src/domain/cds-tables.ts.
 */
final class CdsTables
{
    public const ENS_LEVELS = ['E1', 'E2', 'E3', 'E4'];
    public const ENS_RANK = ['E1' => 1, 'E2' => 2, 'E3' => 3, 'E4' => 4];

    /** Qualifications mélanges, de la moins à la plus étendue (III-17 a, III-18 a). */
    public const GAS_QUAL_RANK = ['PN' => 1, 'PN-C' => 2, 'PTH-40' => 3, 'PTH-70' => 4, 'PTH-120' => 5];

    /** A322-76 / A322-92 / A322-98 — limites absolues. */
    public const LIMIT_AIR_MAX = 60;
    public const LIMIT_BASSIN_DEROGATION_MAX = 6;
    public const LIMIT_PPO2_MAX = 1.6;

    /** A322-73 / A322-89 — âge minimal pour l'autonomie. */
    public const AUTONOMIE_AGE_MIN = [12 => 16, 20 => 16, 40 => 17, 60 => 18];

    /** Annexe III-16 b — plongée autonome : effectif maximal. */
    public const AUTONOMIE_MAX = 3;

    /** Annexe III-16 a — enseignement à l'air en milieu naturel. */
    public const AIR_ENSEIGNEMENT = [
        6  => ['minE' => 'E1', 'max' => 4, 'maxBapteme' => 1, 'extra' => true],
        12 => ['minE' => 'E2', 'max' => 4, 'extra' => true],
        20 => ['minE' => 'E2', 'max' => 4, 'extra' => true],
        40 => ['minE' => 'E3', 'max' => 4, 'extra' => true],
        60 => ['minE' => 'E4', 'max' => 4, 'extra' => false],
    ];

    /** Annexe III-16 b — exploration à l'air en milieu naturel (plongée encadrée). */
    public const AIR_EXPLORATION = [
        6  => ['minE' => 'E1', 'gp' => true,  'max' => 4, 'extra' => true, 'debutants' => true],
        12 => ['minE' => 'E2', 'gp' => true,  'max' => 4, 'extra' => true],
        20 => ['minE' => 'E2', 'gp' => true,  'max' => 4, 'extra' => true],
        40 => ['minE' => 'E3', 'gp' => true,  'max' => 4, 'extra' => true],
        60 => ['minE' => 'E4', 'gp' => false, 'max' => 4, 'extra' => false],
    ];

    /** Annexe III-17 b — enseignement au nitrox (encadrant + PN-C). */
    public const NITROX_ENSEIGNEMENT = [
        6  => ['minE' => 'E2', 'max' => 4, 'maxBapteme' => 1, 'extra' => true, 'elevePN' => false],
        12 => ['minE' => 'E2', 'max' => 4, 'extra' => true, 'elevePN' => false],
        20 => ['minE' => 'E2', 'max' => 4, 'extra' => true, 'elevePN' => false],
        40 => ['minE' => 'E3', 'max' => 4, 'extra' => true, 'elevePN' => true],
        60 => ['minE' => 'E4', 'max' => 4, 'extra' => false, 'elevePN' => true],
    ];

    /** Annexe III-17 c — exploration au nitrox (pas de ligne 0-6 m). */
    public const NITROX_EXPLORATION = [
        12 => ['minE' => 'E2', 'gp' => true,  'max' => 4, 'extra' => true],
        20 => ['minE' => 'E2', 'gp' => true,  'max' => 4, 'extra' => true],
        40 => ['minE' => 'E3', 'gp' => true,  'max' => 4, 'extra' => true],
        60 => ['minE' => 'E4', 'gp' => false, 'max' => 4, 'extra' => false],
    ];

    /** Annexe III-18 b — enseignement au trimix / héliox. */
    public const TRIMIX_ENSEIGNEMENT = [
        40 => ['minE' => 'E3', 'encadrantQual' => 'PTH-70',  'eleveAir' => 40, 'eleveQual' => 'PN-C',   'max' => 4],
        70 => ['minE' => 'E4', 'encadrantQual' => 'PTH-120', 'eleveAir' => 60, 'eleveQual' => 'PTH-40', 'max' => 4],
        80 => ['minE' => 'E4', 'encadrantQual' => 'PTH-120', 'eleveAir' => 60, 'eleveQual' => 'PTH-70', 'max' => 4],
    ];

    /** Annexe III-18 c — exploration au trimix / héliox. */
    public const TRIMIX_EXPLORATION = [
        40 => ['minE' => 'E3', 'encadrantQual' => 'PTH-40',  'air' => 40, 'qual' => 'PTH-40',  'max' => 4],
        70 => ['minE' => 'E4', 'encadrantQual' => 'PTH-70',  'air' => 60, 'qual' => 'PTH-70',  'max' => 4],
        80 => ['minE' => 'E4', 'encadrantQual' => 'PTH-120', 'air' => 60, 'qual' => 'PTH-120', 'max' => 4],
    ];

    public const TRIMIX_AUTONOMIE = [
        40  => ['air' => 40, 'qual' => 'PTH-40'],
        70  => ['air' => 60, 'qual' => 'PTH-70'],
        80  => ['air' => 60, 'qual' => 'PTH-120'],
        120 => ['air' => 60, 'qual' => 'PTH-120'],
    ];

    /** Annexe III-15 a (+ A322-98) — qualification minimale du directeur de plongée. */
    public const DP_QUALIF = [
        'N5' => ['naturel' => true,  'bassin' => false, 'enseignement' => false, 'airEnseignement' => null, 'trimix' => null],
        'E1' => ['naturel' => false, 'bassin' => true,  'enseignement' => true,  'airEnseignement' => null, 'trimix' => null],
        'E2' => ['naturel' => false, 'bassin' => true,  'enseignement' => true,  'airEnseignement' => null, 'trimix' => null],
        'E3' => ['naturel' => true,  'bassin' => true,  'enseignement' => true,  'airEnseignement' => 40,   'trimix' => ['enseignement' => 40, 'exploration' => 70]],
        'E4' => ['naturel' => true,  'bassin' => true,  'enseignement' => true,  'airEnseignement' => null, 'trimix' => ['enseignement' => 80, 'exploration' => 120]],
    ];

    /** Plus petit espace d'évolution du tableau qui contient `$profMax`. */
    public static function spaceFor(float $profMax, array $table): ?int
    {
        $keys = array_keys($table);
        sort($keys, SORT_NUMERIC);
        foreach ($keys as $k) {
            if ($profMax <= $k) return (int)$k;
        }
        return null;
    }
}
