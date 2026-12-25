<?php
declare(strict_types=1);

/** Air et nitrox en milieu naturel : enseignement, exploration encadrée, autonomie. */
final class AirNitroxChecks
{
    public static function checkEnseignement(array $ctx, callable $add): void
    {
        $nitrox = $ctx['gas']['nitrox'];
        $table  = $nitrox ? CdsTables::NITROX_ENSEIGNEMENT : CdsTables::AIR_ENSEIGNEMENT;
        $ref    = $nitrox ? 'III-17 b' : 'III-16 a';
        $space  = CdsTables::spaceFor($ctx['profMax'], $table);
        if ($space === null) return;
        $row = $table[$space];
        $enc = $ctx['encadrant'];
        if ($enc === null) {
            $add('err', 'ENS_NO_ENSEIGNANT', 'Enseignement : un enseignant (E1 → E4) doit encadrer la palanquée.', $ref);
        } elseif (PalMember::personRank($enc) < Aptitudes::ensRank($row['minE'])) {
            $add('err', 'ENS_LEVEL',
                'Enseignement' . ($nitrox ? ' au nitrox' : '') . " dans l'espace 0-{$space} m : encadrant {$row['minE']} minimum (actuellement " . PalMember::aptOf($enc) . ').',
                $ref, [PalMember::memberId($enc)]);
        }
        $encadres = $ctx['encadres'];
        $nEnc     = count($encadres);
        $baptises = array_filter($encadres, function ($m) {
            return PalMember::aptOf($m) === 'Baptême';
        });
        if (count($baptises) > 0) {
            // La profondeur (0-6 m) est contrôlée par APT_DEPTH (aptitude « Baptême »).
            if ($nEnc > ($row['maxBapteme'] ?? 1)) {
                $add('err', 'EFFECTIF_BAPTEME', "Baptême : 1 baptisé par encadrant ({$nEnc} plongeurs encadrés).", $ref, PalMember::ids($encadres));
            }
        } elseif (PalChecks::effectifEncadres($ctx, $row) > $row['max']) {
            $add('err', 'EFFECTIF_ENCADRES', "Enseignement : {$row['max']} plongeurs maximum par encadrant ({$nEnc} actuellement).", $ref, PalMember::ids($encadres));
        }
        if ($nitrox) self::checkNitroxEleves($ctx, $space, $ref, $add);
        PalChecks::checkExtras($ctx, $row, $ref, $add);
    }

    /** III-17 b : seuls baptêmes et débutants de 0-6 m ne justifient pas d'aptitude PE. */
    private static function checkNitroxEleves(array $ctx, int $space, string $ref, callable $add): void
    {
        $debutants = array_values(array_filter($ctx['encadres'], [PalMember::class, 'isDebutant']));
        if (count($debutants) > 0 && $space > 6) {
            $add('err', 'NX_DEBUTANT', 'Nitrox en enseignement : débutants dans l\'espace de 0 à 6 m uniquement.', $ref, PalMember::ids($debutants));
        }
    }

    public static function checkExplorationEncadree(array $ctx, callable $add): void
    {
        $nitrox = $ctx['gas']['nitrox'];
        $table  = $nitrox ? CdsTables::NITROX_EXPLORATION : CdsTables::AIR_EXPLORATION;
        $ref    = $nitrox ? 'III-17 c' : 'III-16 b';
        $space  = CdsTables::spaceFor($ctx['profMax'], $table);
        if ($space === null) return;
        $row    = $table[$space];
        $enc    = $ctx['encadrant'];
        $encApt = PalMember::aptOf($enc);
        // Compétence de la personne (III-16 b « E3 ou GP ou P4 »), pas seulement du rôle choisi.
        $competent = PalMember::personRank($enc) >= Aptitudes::ensRank($row['minE']) || ($row['gp'] && PalMember::isGpQualified($enc));
        if (!$competent) {
            $needed = $row['gp'] ? "{$row['minE']}, GP ou P4" : $row['minE'];
            $add('err', 'EXPLO_COMPETENCE',
                "Exploration encadrée dans l'espace 0-{$space} m : encadrant {$needed} minimum (actuellement {$encApt}).",
                $ref, [PalMember::memberId($enc)]);
        }
        $debutants = array_values(array_filter($ctx['encadres'], [PalMember::class, 'isDebutant']));
        if (count($debutants) > 0 && ($nitrox || $ctx['profMax'] > 6)) {
            $add('err', 'DEBUTANT_EXPLO', 'Débutants en exploration : espace de 0 à 6 m, à l\'air uniquement.', $ref, PalMember::ids($debutants));
        }
        $nEnc = count($ctx['encadres']);
        if (PalChecks::effectifEncadres($ctx, $row) > $row['max']) {
            $add('err', 'EFFECTIF_ENCADRES', "Exploration encadrée : {$row['max']} plongeurs maximum par encadrant ({$nEnc} actuellement).", $ref, PalMember::ids($ctx['encadres']));
        }
        PalChecks::checkExtras($ctx, $row, $ref, $add);
    }

    public static function checkAutonomie(array $ctx, callable $add): void
    {
        $ref = 'III-16 b';
        $encadresOnly = array_values(array_filter($ctx['membres'], function ($m) {
            return PalMember::aptOf($m) === 'Baptême' || PalMember::isDebutant($m);
        }));
        if (count($encadresOnly) > 0) {
            $add('err', 'AUTO_ENCADREMENT', 'Baptême ou débutant : un encadrant est obligatoire.', $ref, PalMember::ids($encadresOnly));
        }
        $pe = array_values(array_filter($ctx['membres'], function ($m) {
            return Aptitudes::peLevel(PalMember::aptOf($m)) !== null && !PalMember::isDebutant($m);
        }));
        if (count($pe) > 0) {
            $add('err', 'AUTO_PE',
                'Plongeurs encadrés (PE) sans encadrant : un GP ou un enseignant est obligatoire, sinon choisir l\'aptitude PA.',
                $ref, PalMember::ids($pe));
        }
        $n = count($ctx['membres']);
        if ($n > CdsTables::AUTONOMIE_MAX) {
            $add('err', 'AUTO_EFFECTIF', "Palanquée autonome : 3 plongeurs maximum ({$n} actuellement).", $ref);
        }
        self::checkAutonomieAges($ctx, $add);
    }

    /** A322-73 : âge minimal selon l'espace d'évolution, pas selon l'aptitude PA choisie. */
    public static function checkAutonomieAges(array $ctx, callable $add): void
    {
        $trimix = $ctx['gas']['trimix'];
        $space  = CdsTables::spaceFor($ctx['profMax'], CdsTables::AUTONOMIE_AGE_MIN) ?? 60;
        $prof   = JsValue::fmt($ctx['profMax']);
        foreach ($ctx['membres'] as $m) {
            $apt = PalMember::aptOf($m);
            $autonome = Aptitudes::paLevel($apt) !== null || strpos($apt, 'PTH') === 0;
            if (!$autonome || PalMember::isBapteme($m)) continue;
            $minAge = $trimix ? 18 : CdsTables::AUTONOMIE_AGE_MIN[$space];
            $ref    = ($space === 60 || $trimix) ? 'A322-73 / A322-89' : 'A322-73';
            $name   = PalMember::memberName($m);
            $age    = JsValue::ageAt(JsValue::strOrNull($m['diver']['date_naissance'] ?? null), $ctx['date']);
            if ($age === null) {
                $add('warn', 'AGE_UNKNOWN', "{$name} : date de naissance non renseignée — autonomie à {$prof} m à partir de {$minAge} ans.", $ref, [PalMember::memberId($m)]);
            } elseif ($age < $minAge) {
                $add('err', 'AGE_AUTONOMIE', "{$name} ({$age} ans) : autonomie à {$prof} m" . ($trimix ? ' au trimix' : '') . " à partir de {$minAge} ans.", $ref, [PalMember::memberId($m)]);
            }
        }
    }

    public static function checkNitroxQuals(array $ctx, callable $add): void
    {
        if (!$ctx['gas']['nitrox']) return;
        $space  = CdsTables::spaceFor($ctx['profMax'], CdsTables::NITROX_ENSEIGNEMENT);
        $ensRow = $space === null ? null : CdsTables::NITROX_ENSEIGNEMENT[$space];
        $needPN = $ctx['mode'] !== 'enseignement' || !empty($ensRow['elevePN']);
        foreach ($ctx['encadres'] as $m) {
            if (PalMember::isBapteme($m)) continue;
            $hasPN = Aptitudes::hasGasQual($m['diver'], 'PN');
            if ($needPN && !$hasPN) {
                $add('err', 'NX_PN', PalMember::memberName($m) . ' : plongée au nitrox → aptitude PN requise.', 'A322-95', [PalMember::memberId($m)]);
            } elseif ($ctx['gas']['nx40plus'] && !Aptitudes::hasGasQual($m['diver'], 'PN-C')) {
                // PN couvre ≤ 40 % d'O₂ (III-17 a) ; seul un élève PN en formation PN-C est toléré.
                $enFormation = $ctx['mode'] === 'enseignement' && $hasPN;
                $add($enFormation ? 'warn' : 'err', 'NX_PNC', PalMember::memberName($m) . " : nitrox > 40 % d'O₂ → aptitude PN-C.", 'III-17 a', [PalMember::memberId($m)]);
            } elseif ($ctx['gas']['nx40plus']) {
                self::checkPncAptitudes($m, $add);
            }
        }
        $enc = $ctx['encadrant'];
        if ($enc !== null && !Aptitudes::hasGasQual($enc['diver'] ?? null, 'PN-C')) {
            $add('err', 'NX_ENCADRANT', PalMember::memberName($enc) . ' : encadrant au nitrox → PN-C requis.', 'A322-74', [PalMember::memberId($enc)]);
        }
        // Seul le gaz fond est soumis à la MOD : pas le nitrox de décompression
        // (Nx > 40 % avec un autre gaz, ou nitrox au trimix).
        if ($ctx['gas']['bottomNitrox']) self::checkPpO2($ctx, $add);
    }

    /** III-17 a : le PN-C suppose PE-40 en encadré, PA-40 en autonomie (sans bonus de formation). */
    private static function checkPncAptitudes(array $m, callable $add): void
    {
        $autonome = Aptitudes::paLevel(PalMember::aptOf($m)) !== null;
        $apts = Aptitudes::getDiverAptitudes($m['diver']);
        $ok = $autonome
            ? (in_array('PA40', $apts, true) || in_array('PA60', $apts, true))
            : (in_array('PE40', $apts, true) || in_array('PE60', $apts, true));
        if ($ok) return;
        $add('err', 'NX_PNC_APT', PalMember::memberName($m) . ' : PN-C → aptitude ' . ($autonome ? 'PA-40' : 'PE-40') . " requise (nitrox > 40 % d'O₂).", 'III-17 a', [PalMember::memberId($m)]);
    }

    /** A322-92 : PpO₂ ≤ 1,6 bar ⇒ profondeur maximale d'utilisation du gaz fond. */
    private static function checkPpO2(array $ctx, callable $add): void
    {
        $o2 = JsValue::num($ctx['pal']['o2'] ?? null);
        if ($o2 >= 100) {
            $add('err', 'O2_PUR_FOND', 'Oxygène pur : utilisable en recycleur ou en décompression, pas comme gaz fond en circuit ouvert.', 'A322-90');
            return;
        }
        // Un O₂ > 40 % avec un Nx ≤ 40 % au fond est celui du gaz de déco.
        if (!($o2 > 21 && $o2 <= $ctx['gas']['bottomO2Max'])) {
            $add('warn', 'O2_UNKNOWN', 'Nitrox : renseigner le % d\'O₂ du gaz fond pour contrôler la profondeur maximale d\'utilisation.', 'A322-92');
            return;
        }
        $mod = (int)floor((CdsTables::LIMIT_PPO2_MAX / ($o2 / 100) - 1) * 10 + 1e-9);
        if ($ctx['profMax'] > $mod) {
            $add('err', 'PPO2_MAX',
                'Nitrox ' . JsValue::fmt($o2) . " % : profondeur maximale d'utilisation {$mod} m (PpO₂ 1,6 bar) — palanquée à " . JsValue::fmt($ctx['profMax']) . ' m.',
                'A322-92');
        }
    }
}
