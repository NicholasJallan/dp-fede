<?php
declare(strict_types=1);

/** Trimix et héliox (III-18 a à c). */
final class TrimixChecks
{
    public static function checkTrimix(array $ctx, callable $add): void
    {
        $publicInterdit = array_values(array_filter($ctx['membres'], function ($m) {
            return PalMember::aptOf($m) === 'Baptême' || PalMember::isDebutant($m);
        }));
        if (count($publicInterdit) > 0) {
            $add('err', 'TX_PUBLIC', 'Trimix : interdit aux baptêmes et débutants.', 'III-18 a', PalMember::ids($publicInterdit));
        }
        if ($ctx['mode'] === 'enseignement') {
            self::checkTrimixEnseignement($ctx, $add);
        } elseif ($ctx['encadrant'] !== null) {
            self::checkTrimixEncadre($ctx, $add);
        } else {
            self::checkTrimixAutonome($ctx, $add);
        }
    }

    private static function checkTrimixEncadrant(array $ctx, array $row, int $space, string $ref, callable $add): void
    {
        $enc = $ctx['encadrant'];
        if ($enc === null) {
            $add('err', 'ENS_NO_ENSEIGNANT', 'Enseignement : un enseignant (E3 ou E4) doit encadrer la palanquée.', $ref);
            return;
        }
        if (PalMember::personRank($enc) < Aptitudes::ensRank('E3')) {
            $add('err', 'TX_GP', 'Trimix : un guide de palanquée ne peut pas encadrer (E3 ou E4 requis).', $ref, [PalMember::memberId($enc)]);
        } elseif (PalMember::personRank($enc) < Aptitudes::ensRank($row['minE'])) {
            $add('err', 'TX_ENCADRANT', "Trimix dans l'espace 0-{$space} m : encadrant {$row['minE']} minimum.", $ref, [PalMember::memberId($enc)]);
        }
        if (!Aptitudes::hasGasQual($enc['diver'] ?? null, $row['encadrantQual'])) {
            $add('err', 'TX_ENCADRANT_QUAL', PalMember::memberName($enc) . " : encadrant {$row['encadrantQual']} requis.", $ref, [PalMember::memberId($enc)]);
        }
        if (count($ctx['extras']) > 0) {
            $add('err', 'EXTRA_NOT_ALLOWED', 'Trimix : pas de plongeur supplémentaire.', $ref, PalMember::ids($ctx['extras']));
        }
    }

    private static function checkTrimixMembers(array $ctx, int $airMin, string $qual, string $ref, callable $add): void
    {
        $prefix = $ctx['encadrant'] !== null ? 'PE' : 'PA';
        foreach ($ctx['encadres'] as $m) {
            if (PalMember::isBapteme($m) || PalMember::isDebutant($m)) continue;
            if (Aptitudes::airLevel(PalMember::aptOf($m)) < $airMin) {
                $add('err', 'TX_AIR', PalMember::memberName($m) . " : aptitude {$prefix}-{$airMin} requise.", $ref, [PalMember::memberId($m)]);
            }
            if (!Aptitudes::hasGasQual($m['diver'], $qual)) {
                $add('err', 'TX_QUAL', PalMember::memberName($m) . " : {$qual} requis.", $ref, [PalMember::memberId($m)]);
            }
        }
    }

    private static function checkTrimixEnseignement(array $ctx, callable $add): void
    {
        $ref   = 'III-18 b';
        $space = CdsTables::spaceFor($ctx['profMax'], CdsTables::TRIMIX_ENSEIGNEMENT);
        if ($space === null) {
            $add('err', 'TX_DEPTH', 'Encadrement au trimix limité à 80 m.', 'A322-76');
            return;
        }
        $row = CdsTables::TRIMIX_ENSEIGNEMENT[$space];
        self::checkTrimixEncadrant($ctx, $row, $space, $ref, $add);
        self::checkTrimixMembers($ctx, $row['eleveAir'], $row['eleveQual'], $ref, $add);
        if (count($ctx['encadres']) > $row['max']) {
            $add('err', 'EFFECTIF_ENCADRES', "Trimix : {$row['max']} plongeurs maximum par encadrant.", $ref, PalMember::ids($ctx['encadres']));
        }
    }

    private static function checkTrimixEncadre(array $ctx, callable $add): void
    {
        $ref   = 'III-18 c';
        $space = CdsTables::spaceFor($ctx['profMax'], CdsTables::TRIMIX_EXPLORATION);
        if ($space === null) {
            $add('err', 'TX_DEPTH', 'Encadrement au trimix limité à 80 m.', 'A322-76');
            return;
        }
        $row = CdsTables::TRIMIX_EXPLORATION[$space];
        self::checkTrimixEncadrant($ctx, $row, $space, $ref, $add);
        self::checkTrimixMembers($ctx, $row['air'], $row['qual'], $ref, $add);
        if (count($ctx['encadres']) > $row['max']) {
            $add('err', 'EFFECTIF_ENCADRES', "Trimix : {$row['max']} plongeurs maximum par encadrant.", $ref, PalMember::ids($ctx['encadres']));
        }
    }

    private static function checkTrimixAutonome(array $ctx, callable $add): void
    {
        $ref   = 'III-18 c';
        $space = CdsTables::spaceFor($ctx['profMax'], CdsTables::TRIMIX_AUTONOMIE);
        if ($space === null) {
            $add('err', 'TX_DEPTH', 'Plongée autonome au trimix limitée à 120 m.', 'A322-76');
            return;
        }
        $row = CdsTables::TRIMIX_AUTONOMIE[$space];
        $pe = array_values(array_filter($ctx['membres'], function ($m) {
            return Aptitudes::peLevel(PalMember::aptOf($m)) !== null;
        }));
        if (count($pe) > 0) {
            $add('err', 'AUTO_PE', 'Plongeurs encadrés (PE) sans encadrant : choisir l\'aptitude PA ou ajouter un encadrant.', $ref, PalMember::ids($pe));
        }
        self::checkTrimixMembers($ctx, $row['air'], $row['qual'], $ref, $add);
        $n = count($ctx['membres']);
        if ($n > CdsTables::AUTONOMIE_MAX) {
            $add('err', 'AUTO_EFFECTIF', "Palanquée autonome : 3 plongeurs maximum ({$n} actuellement).", $ref);
        }
        AirNitroxChecks::checkAutonomieAges($ctx, $add);
    }
}
