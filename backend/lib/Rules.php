<?php
declare(strict_types=1);

/**
 * Règles FFESSM / Code du sport : validation des palanquées.
 *
 * Portage fidèle de src/domain/pal-rules.ts ; tableaux dans Cds/CdsTables.php,
 * contrôles par thème dans Cds/*Checks.php.
 *
 * Les codes d'issues sont stables et partagés avec le front ; les cas de
 * référence vivent dans tests/fixtures/pal-rules.json, exécutés côté JS
 * (tests/pal-rules.test.js) ET côté PHP (tests-php/RulesFixturesTest.php).
 */
final class Rules
{
    /**
     * Validation complète d'une palanquée.
     *
     * @param array      $pal        { membres, profMax, melanges, mode?, o2? }
     * @param array      $diversById diverId → plongeur
     * @param array      $answers    { milieu, date, dp_qual, site_prof_max, ... }
     * @param array|null $dp         plongeur DP { niveau_encadrant, nitrox, trimix }
     * @return list<array{tone:string, code:string, text:string, ref:?string, ids:string[]}>
     */
    public static function validatePal(array $pal, array $diversById, array $answers, ?array $dp): array
    {
        $issues = [];
        $add = function (string $tone, string $code, string $text, ?string $ref = null, array $ids = []) use (&$issues): void {
            $issues[] = ['tone' => $tone, 'code' => $code, 'text' => $text, 'ref' => $ref, 'ids' => array_values($ids)];
        };

        $membres = PalContext::resolveMembres($pal, $diversById);
        if (count($membres) === 0) {
            $add('warn', 'PAL_EMPTY', 'Palanquée vide.');
            return $issues;
        }
        if (count($membres) === 1) {
            $add('err', 'PAL_SOLO', 'Une palanquée compte au moins deux plongeurs.', 'A322-73');
        }
        $sans = array_values(array_filter($membres, function ($m) {
            return PalMember::aptOf($m) === '';
        }));
        if (count($sans) > 0) {
            $add('err', 'APT_MISSING', count($sans) . ' membre(s) sans aptitude sélectionnée — veuillez compléter avant de continuer.', null, PalMember::ids($sans));
            return $issues;
        }
        if (!(JsValue::num($pal['profMax'] ?? null) > 0)) {
            $add('err', 'PROF_MISSING', 'Profondeur maximale prévue non renseignée : l\'espace d\'évolution ne peut pas être contrôlé.', 'A322-72');
            return $issues;
        }
        if (count(JsValue::listOf($pal['melanges'] ?? null)) === 0) {
            $add('warn', 'GAS_NONE', 'Aucun mélange respiratoire sélectionné : la palanquée est considérée à l\'air.');
        }

        $ctx = PalContext::buildContext($pal, $membres, $answers, $dp);
        if (($pal['mode'] ?? null) === 'exploration' && $ctx['mode'] === 'enseignement') {
            $add('warn', 'MODE_BAPTEME', 'Un baptême relève de l\'enseignement : la palanquée est traitée en enseignement.', 'III-16 a');
        } elseif (!JsValue::truthy($pal['mode'] ?? null) && $ctx['encadrant'] !== null
            && in_array(PalMember::aptOf($ctx['encadrant']), CdsTables::ENS_LEVELS, true)
            && !in_array('Baptême', PalMember::aptitudesOf($ctx['membres']), true)) {
            $add('warn', 'MODE_IMPLICIT', 'Préciser s\'il s\'agit d\'enseignement ou d\'exploration (traitée en enseignement par défaut).', 'A322-75');
        }
        PalChecks::checkAptitudesJustified($ctx, $add);
        PalChecks::checkMedical($ctx, $add);
        PalChecks::checkAirLimit($ctx, $add);
        PalChecks::checkLegacyTrimixRoles($ctx, $add);
        self::checkComposition($ctx, $add);
        AirNitroxChecks::checkNitroxQuals($ctx, $add);
        DpChecks::checkDp($ctx, $add);

        $hasErr = false;
        foreach ($issues as $i) {
            if ($i['tone'] === 'err') { $hasErr = true; break; }
        }
        if (!$hasErr) {
            $type = Aptitudes::getPalType(JsValue::listOf($pal['membres'] ?? null), $ctx['mode']);
            $labels = ['bapteme' => 'baptême', 'formation' => 'enseignement',
                'guidee' => 'exploration encadrée', 'exploration' => 'exploration en autonomie'];
            $add('ok', 'OK', 'Composition conforme — ' . ($labels[$type] ?? $type) . '.');
        }
        return $issues;
    }

    /**
     * Valide toutes les palanquées d'une plongée. Seules les issues 'err'
     * bloquent (ok=false) ; 'warn' est informatif, 'ok' ignoré.
     * @return array{ok:bool, errors:string[], warnings:string[], issues:array}
     */
    public static function validateDive(array $palanquees, array $diversById, array $answers, ?array $dp): array
    {
        $errors   = [];
        $warnings = [];
        $all      = [];
        foreach (array_values($palanquees) as $i => $pal) {
            $label = 'P' . ($i + 1);
            foreach (self::validatePal(is_array($pal) ? $pal : [], $diversById, $answers, $dp) as $issue) {
                $msg = "{$label} : {$issue['text']}";
                if ($issue['tone'] === 'err')  $errors[]   = $msg;
                if ($issue['tone'] === 'warn') $warnings[] = $msg;
                if ($issue['tone'] !== 'ok')   $all[]      = $issue + ['pal' => $label];
            }
        }
        return ['ok' => empty($errors), 'errors' => $errors, 'warnings' => $warnings, 'issues' => $all];
    }

    private static function checkComposition(array $ctx, callable $add): void
    {
        if ($ctx['bassin']) {
            PalChecks::checkBassin($ctx, $add);
            return;
        }
        if ($ctx['gas']['trimix']) {
            TrimixChecks::checkTrimix($ctx, $add);
            return;
        }
        PalChecks::checkDepthByAptitude($ctx, $add);
        if ($ctx['mode'] === 'enseignement') {
            AirNitroxChecks::checkEnseignement($ctx, $add);
        } elseif ($ctx['encadrant'] !== null) {
            AirNitroxChecks::checkExplorationEncadree($ctx, $add);
        } else {
            AirNitroxChecks::checkAutonomie($ctx, $add);
        }
    }
}
