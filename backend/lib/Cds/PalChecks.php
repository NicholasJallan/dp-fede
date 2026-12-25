<?php
declare(strict_types=1);

/**
 * Contrôles transverses : aptitudes justifiées, certificat médical, profondeur,
 * limite de l'air, encadrants supplémentaires, bassin de 6 m au plus.
 */
final class PalChecks
{
    public static function checkAptitudesJustified(array $ctx, callable $add): void
    {
        $palContext = ['maxEnsLevel' => Aptitudes::getMaxEnsLevel($ctx['membres']), 'mode' => $ctx['bonusMode']];
        foreach ($ctx['membres'] as $m) {
            if (PalMember::isBapteme($m)) continue;
            $allowed = Aptitudes::getDiverAptitudes($m['diver'], false, $palContext);
            $apt = PalMember::aptOf($m);
            if (!in_array($apt, $allowed, true)) {
                $add('err', 'APT_NOT_JUSTIFIED',
                    PalMember::memberName($m) . " : aptitude {$apt} non justifiée par ses brevets pour cette palanquée.",
                    'A322-77', [PalMember::memberId($m)]);
            }
        }
    }

    public static function checkMedical(array $ctx, callable $add): void
    {
        foreach ($ctx['membres'] as $m) {
            if (PalMember::isBapteme($m)) continue;
            $medical = $m['diver']['medical'] ?? null;
            if (!JsValue::truthy($medical)) {
                $add('warn', 'MEDICAL_MISSING', PalMember::memberName($m) . ' : date du certificat médical non renseignée.', null, [PalMember::memberId($m)]);
                continue;
            }
            $medical = (string)$medical;
            $issued  = JsValue::parseCalendarDate($medical);
            if ($issued === null || $ctx['date'] === null) continue;
            $expiry = $issued->modify('+1 year');
            if ($expiry < $ctx['date']) {
                $add('err', 'MEDICAL_EXPIRED',
                    'Certificat médical de ' . PalMember::memberName($m) . " expiré (émis le {$medical}, valable jusqu'au " . $expiry->format('d/m/Y') . ').',
                    null, [PalMember::memberId($m)]);
            }
        }
    }

    public static function checkDepthByAptitude(array $ctx, callable $add): void
    {
        foreach ($ctx['encadres'] as $m) {
            $apt   = PalMember::aptOf($m);
            $limit = Aptitudes::aptitudeMaxDepth($apt);
            if ($ctx['profMax'] > $limit) {
                $add('err', 'APT_DEPTH',
                    "{$apt} de " . PalMember::memberName($m) . " limité à {$limit} m (palanquée à " . JsValue::fmt($ctx['profMax']) . ' m).',
                    'A322-73', [PalMember::memberId($m)]);
            }
        }
    }

    public static function checkAirLimit(array $ctx, callable $add): void
    {
        if ($ctx['gas']['trimix'] && !$ctx['gas']['air']) return;
        if ($ctx['profMax'] > CdsTables::LIMIT_AIR_MAX) {
            $add('err', 'AIR_60', "Plongée à l'air ou au nitrox limitée à 60 m (palanquée à " . JsValue::fmt($ctx['profMax']) . ' m).', 'A322-76');
        }
    }

    /**
     * Effectif encadré hors plongeur supplémentaire : un GP / P4 inscrit avec
     * une aptitude PE (+ PN-C au nitrox) peut tenir le rôle du (*) s'il n'y a
     * pas déjà d'extra.
     */
    public static function effectifEncadres(array $ctx, array $row): int
    {
        $n = count($ctx['encadres']);
        if (!empty($row['extra']) && count($ctx['extras']) === 0 && $n > $row['max']) {
            foreach ($ctx['encadres'] as $m) {
                // Au nitrox, le (*) doit aussi justifier PN-C (III-17 b/c).
                if (PalMember::isGpQualified($m) && (!$ctx['gas']['nitrox'] || Aptitudes::hasGasQual($m['diver'] ?? null, 'PN-C'))) return $n - 1;
            }
        }
        return $n;
    }

    public static function checkExtras(array $ctx, ?array $row, string $ref, callable $add): void
    {
        $extras = $ctx['extras'];
        if (count($extras) === 0) return;
        if ($row === null || empty($row['extra'])) {
            $add('err', 'EXTRA_NOT_ALLOWED', 'Pas de plongeur supplémentaire dans cet espace d\'évolution.', $ref, PalMember::ids($extras));
            return;
        }
        if (count($extras) > 1) {
            $add('err', 'EXTRA_TOO_MANY', 'Un seul plongeur supplémentaire (GP ou P4) est admis en plus de l\'encadrant.', $ref, PalMember::ids($extras));
        }
        foreach ($extras as $m) {
            if (PalMember::isGpQualified($m)) continue;
            $add('err', 'EXTRA_NOT_GP', PalMember::memberName($m) . ' : le plongeur supplémentaire doit être au minimum GP ou P4.', $ref, [PalMember::memberId($m)]);
        }
        if ($ctx['gas']['nitrox']) {
            foreach ($extras as $m) {
                if (Aptitudes::hasGasQual($m['diver'], 'PN-C')) continue;
                $add('err', 'EXTRA_NX', PalMember::memberName($m) . ' : plongeur supplémentaire au nitrox → PN-C requis.', 'III-17 b/c', [PalMember::memberId($m)]);
            }
        }
    }

    public static function checkBassin(array $ctx, callable $add): void
    {
        $ref       = 'A322-98';
        $membres   = $ctx['membres'];
        $baptises  = array_values(array_filter($membres, function ($m) {
            return PalMember::aptOf($m) === 'Baptême';
        }));
        $debutants = array_values(array_filter($membres, [PalMember::class, 'isDebutant']));
        $canBaptize = false;
        $hasEnseignant = false;
        foreach ($membres as $m) {
            $apt = PalMember::aptOf($m);
            if (Aptitudes::isEncadrantRole($apt) && (in_array($apt, CdsTables::ENS_LEVELS, true) || PalMember::isGpQualified($m))) $canBaptize = true;
            if (PalMember::personRank($m) > 0) $hasEnseignant = true;
        }
        if (count($baptises) > 0 && !$canBaptize) {
            $add('err', 'BASSIN_BAPTEME', 'Baptême en piscine / fosse : un enseignant, un GP ou un P4 doit l\'effectuer.', $ref, PalMember::ids($baptises));
        }
        if (count($debutants) > 0 && $ctx['encadrant'] === null) {
            $add('err', 'BASSIN_DEBUTANT', 'Débutants : un encadrant est requis (seuls les PE-12 peuvent être autonomes).', $ref, PalMember::ids($debutants));
        } elseif (count($debutants) > 0 && $ctx['mode'] === 'enseignement' && !$hasEnseignant) {
            $add('err', 'BASSIN_DEBUTANT', 'Débutants en formation : un enseignant (E1 → E4) est requis.', $ref, PalMember::ids($debutants));
        }
        $nEnc = count($ctx['encadres']);
        if ($ctx['encadrant'] !== null && $nEnc > 4) {
            $add('warn', 'BASSIN_EFFECTIF', "{$nEnc} plongeurs pour un encadrant : au-delà de 4, vérifier que la surveillance reste assurée.", $ref);
        }
    }

    public static function checkLegacyTrimixRoles(array $ctx, callable $add): void
    {
        if ($ctx['gas']['trimix']) return;
        $pth = array_values(array_filter($ctx['membres'], function ($m) {
            $apt = PalMember::aptOf($m);
            return $apt === 'PTH70' || $apt === 'PTH120';
        }));
        if (count($pth) > 0) {
            $add('err', 'TX_ROLE_NO_GAS', 'Aptitude PTH choisie sans mélange trimix déclaré pour la palanquée.', 'A322-96', PalMember::ids($pth));
        }
    }
}
