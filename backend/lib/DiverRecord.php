<?php
declare(strict_types=1);

/** Fiche plongeur : corps de requête ↔ colonnes de la table divers. */
final class DiverRecord
{
    public const RECYCLEURS = ['Revo', 'AP', 'Triton', 'JJccr', 'Xccr', 'Megalodon', 'Shark', 'Submatix', 'Autre'];

    /** @return array<string,mixed> ligne du club, 404 sinon */
    public static function findOrAbort(string $clubId, string $diverId): array
    {
        return Db::row('SELECT * FROM divers WHERE id=? AND club_id=?', [$diverId, $clubId])
            ?? Json::abort(404, 'Plongeur introuvable');
    }

    public static function validated(array $body, string $clubId): Validate
    {
        // Juridiction de l'annuaire : celle du club (le certificat médical n'est
        // pas exigé de tous les pratiquants en Polynésie, arrêté n° 199 CM art. 12).
        $club   = Db::row('SELECT jurisdiction FROM clubs WHERE id=?', [$clubId]);
        $errors = DiverValidation::errors($body, Jurisdiction::normalize($club['jurisdiction'] ?? null) ?? Jurisdiction::DEFAULT);
        if ($errors) Json::abort(422, implode('; ', $errors));
        return new Validate($body);
    }

    /**
     * Colonnes à écrire (création et modification).
     *
     * @param array<string,mixed> $body
     * @return array<string,mixed>
     */
    public static function columns(array $body, Validate $v): array
    {
        return self::baseValues($v) + self::extraValues($body, $v);
    }

    /** Colonnes historiques de la fiche, toujours écrites (POST / PUT). */
    private static function baseValues(Validate $v): array
    {
        return [
            'nom'              => $v->str('nom'),
            'prenom'           => $v->str('prenom'),
            'licence'          => $v->str('licence'),
            'niveau'           => self::legacyNiveau($v),
            'niveau_plongeur'  => $v->nullable('niveau_plongeur'),
            'niveau_encadrant' => $v->nullable('niveau_encadrant'),
            'qualifs'          => json_encode(self::qualifs($v), JSON_UNESCAPED_UNICODE),
            'aptitudes_sup'    => json_encode($v->arr('aptitudes_sup'), JSON_UNESCAPED_UNICODE),
            'medical'          => $v->nullable('medical'),
            'notes'            => $v->str('notes'),
            'date_naissance'   => $v->nullable('date_naissance') ?: null,
        ];
    }

    /**
     * Colonnes ajoutées en phase 5 : écrites UNIQUEMENT si présentes dans le
     * corps. Un client antérieur (qui ne les connaît pas) n'efface donc pas une
     * fin de licence ou une autorisation parentale importées.
     */
    private static function extraValues(array $body, Validate $v): array
    {
        $out = [];
        foreach (['licence_fin', 'representant_legal', 'autorisation_parentale_saison'] as $col) {
            if (array_key_exists($col, $body)) $out[$col] = $v->nullable($col);
        }
        // Profil polynésien (validé par DiverValidation) : null = déduit des niveaux FFESSM.
        if (array_key_exists('pf', $body)) {
            [$pf]      = PfProfile::sanitize($body['pf']);
            $out['pf'] = $pf === null ? null : json_encode($pf, JSON_UNESCAPED_UNICODE);
        }
        return $out;
    }

    private static function legacyNiveau(Validate $v): string
    {
        // Keep niveau col for backward compat; prefer encadrant > plongeur
        $ne = $v->nullable('niveau_encadrant');
        $np = $v->nullable('niveau_plongeur');
        return $ne ?: ($np ?: '');
    }

    private static function qualifs(Validate $v): array
    {
        $nitrox    = array_values(array_intersect($v->arr('nitrox'),    ['PN','PN-C']));
        $trimix    = array_values(array_intersect($v->arr('trimix'),    ['PTH-40','PTH-70','PTH-120']));
        $recs      = array_values(array_intersect($v->arr('recycleurs'), self::RECYCLEURS));
        $diplome   = isset(Encadrement::DIPLOMES_PRO[$v->str('diplome_pro')]) ? $v->str('diplome_pro') : null;
        $rifap     = (bool)($v->nullable('rifap') ?? false);
        $tiv       = (bool)($v->nullable('tiv')   ?? false);
        return ['nitrox' => $nitrox, 'trimix' => $trimix, 'recycleurs' => $recs,
                'diplome' => $diplome, 'rifap' => $rifap, 'tiv' => $tiv];
    }

    public static function decode(array $row): array
    {
        // Decode structured qualifs (new format) or legacy array
        $raw = json_decode($row['qualifs'] ?? '[]', true) ?? [];
        if (isset($raw['nitrox'])) {
            // New structured format
            $row['nitrox']    = $raw['nitrox']    ?? [];
            $row['trimix']    = $raw['trimix']    ?? [];
            $row['recycleurs']= $raw['recycleurs']?? [];
            $row['diplome_pro']= $raw['diplome']  ?? null;
            $row['rifap']     = (bool)($raw['rifap'] ?? false);
            $row['tiv']       = (bool)($raw['tiv']   ?? false);
        } else {
            // Legacy flat array — map to new fields best-effort
            $row['nitrox']    = array_values(array_intersect($raw, ['PN','PN-C']));
            $row['trimix']    = array_values(array_intersect($raw, ['PTH-40','PTH-70','PTH-120']));
            $row['recycleurs']= [];
            $row['diplome_pro']= null;
            $row['rifap']     = in_array('RIFAP', $raw, true);
            $row['tiv']       = in_array('TIV',   $raw, true);
        }
        $row['aptitudes_sup'] = json_decode($row['aptitudes_sup'] ?? '[]', true) ?? [];
        $row['pf'] = isset($row['pf']) ? json_decode((string)$row['pf'], true) : null;
        // Le client a besoin du flag « supprimé » pour appliquer le delete dans son
        // store local. updated_at sert au cursor de sync (?since=).
        $row['deleted'] = !empty($row['deleted_at']);
        // Keep legacy qualifs for any old consumers
        $row['qualifs'] = $raw;
        return $row;
    }
}
