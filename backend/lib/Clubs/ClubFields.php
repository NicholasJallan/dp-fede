<?php
declare(strict_types=1);

/** Champs d'un club : validation, normalisation, comparaison, vue publique (pur). */
final class ClubFields
{
    /** 'patente' : moniteur indépendant rémunéré (Polynésie française, LP 18). */
    public const STRUCTURE_TYPES = ['club', 'sca', 'patente', 'csa', 'autre'];

    /** Longueur minimale du nom d'un club créé. */
    public const MIN_NAME_LENGTH = 2;

    /** Numéro d'urgence affiché quand le club n'en a pas défini. */
    public const DEFAULT_URGENCE = '112';

    /** Champs du club exposés sous leur ancien nom users.club_* (compatibilité /api/auth/me). */
    private const LEGACY_FIELD_MAP = [
        'club_nom'         => 'nom',
        'club_numero'      => 'numero_ffessm',
        'club_siret'       => 'siret',
        'structure_type'   => 'structure_type',
        'president_prenom' => 'president_prenom',
        'president_nom'    => 'president_nom',
        'president_tel'    => 'president_tel',
        'urgence_defaut'   => 'urgence_defaut',
        'club_jurisdiction' => 'jurisdiction',
    ];

    /** Champs modifiables du club, avec leur longueur maximale. */
    public const EDITABLE_FIELDS = [
        'nom'              => 200,
        'numero_ffessm'    => 50,
        'siret'            => 50,
        'structure_type'   => 20,
        'president_prenom' => 100,
        'president_nom'    => 100,
        'president_tel'    => 30,
        'urgence_defaut'   => 20,
        'jurisdiction'     => 2,
    ];

    /**
     * Superpose les informations du club aux anciens champs users.club_*
     * (le front actuel lit club_nom, president_nom… dans /api/auth/me).
     */
    public static function profileOverlay(array $user, ?array $club, ?string $role, int $clubCount): array
    {
        if ($club !== null) {
            foreach (self::LEGACY_FIELD_MAP as $legacy => $field) {
                $user[$legacy] = $club[$field] ?? null;
            }
            // Même repli que les fiches PDF (DivePdf::clubProfile).
            $user['urgence_defaut'] = ($club['urgence_defaut'] ?? null) ?: self::DEFAULT_URGENCE;
            $user['club_jurisdiction'] = Jurisdiction::normalize($club['jurisdiction'] ?? null) ?? Jurisdiction::DEFAULT;
        }
        $user['club_id']    = $club['id'] ?? null;
        $user['club_role']  = $role;
        $user['club_count'] = $clubCount;
        return $user;
    }

    /**
     * Traduit les anciens champs users.club_* d'un corps PATCH /api/auth/account
     * en champs du club (seulement ceux présents dans le corps).
     *
     * @return array<string,string|null>
     */
    public static function fieldsFromLegacyBody(array $body): array
    {
        $out = [];
        foreach (self::LEGACY_FIELD_MAP as $legacy => $field) {
            if (array_key_exists($legacy, $body)) {
                $out[$field] = $body[$legacy] === null ? null : trim((string)$body[$legacy]);
            }
        }
        return $out;
    }

    /**
     * Valide et normalise une mise à jour des informations du club.
     *
     * @return array{0: array<string,string|null>, 1: string[]} [champs, erreurs]
     */
    public static function sanitizeClubFields(array $input): array
    {
        $fields = [];
        $errors = [];
        foreach (self::EDITABLE_FIELDS as $field => $max) {
            if (!array_key_exists($field, $input)) continue;
            $raw = $input[$field];
            if ($field === 'jurisdiction') {
                // Colonne NOT NULL : une valeur inconnue est refusée, pas effacée.
                $jurisdiction = Jurisdiction::normalize($raw);
                if ($jurisdiction === null) {
                    $errors[] = 'jurisdiction : valeur invalide (FR ou PF attendu)';
                } else {
                    $fields[$field] = $jurisdiction;
                }
                continue;
            }
            if ($raw !== null && !is_scalar($raw)) {
                $errors[] = "{$field} : valeur invalide";
                continue;
            }
            $v = $raw === null ? '' : trim((string)$raw);
            if (mb_strlen($v) > $max) {
                $errors[] = "{$field} ne doit pas dépasser {$max} caractères";
                continue;
            }
            if ($field === 'structure_type') {
                $fields[$field] = in_array($v, self::STRUCTURE_TYPES, true) ? $v : null;
                continue;
            }
            if ($field === 'nom') $v = self::normalizeName($v);
            if ($field === 'numero_ffessm' || $field === 'siret') $v = self::normalizeIdentifier($v);
            $nullable = !in_array($field, ['nom', 'numero_ffessm', 'siret'], true);
            $fields[$field] = ($v === '' && $nullable) ? null : $v;
        }
        return [$fields, $errors];
    }

    /** Nom d'un club : espaces superflus retirés (« Bulles  en Valais » → « Bulles en Valais »). */
    public static function normalizeName(string $nom): string
    {
        return trim((string)preg_replace('/\s+/u', ' ', $nom));
    }

    /**
     * Numéro de club (FFESSM, agrément SCA, FPESSM) ou SIRET / N° TAHITI :
     * sans espaces, points, tirets ni barres obliques, en majuscules
     * (« 06 13 0045 » → « 06130045 »). Même règle que la migration 014.
     */
    public static function normalizeIdentifier(string $value): string
    {
        return mb_strtoupper((string)preg_replace('#[\s./-]+#u', '', $value));
    }

    /**
     * Valide les champs d'un NOUVEAU club : nom obligatoire, type de
     * structure connu. Les autres champs suivent sanitizeClubFields.
     *
     * @return array{0: array<string,string|null>, 1: string[]} [champs, erreurs]
     */
    public static function sanitizeNewClub(array $input): array
    {
        [$fields, $errors] = self::sanitizeClubFields($input);
        if (mb_strlen((string)($fields['nom'] ?? '')) < self::MIN_NAME_LENGTH) {
            $errors[] = 'Nom du club obligatoire (' . self::MIN_NAME_LENGTH . ' caractères au moins)';
        }
        if (($fields['structure_type'] ?? null) === null) {
            $errors[] = 'Type de structure obligatoire (' . implode(', ', self::STRUCTURE_TYPES) . ')';
        }
        $fields['jurisdiction'] = $fields['jurisdiction'] ?? Jurisdiction::DEFAULT;
        return [$fields, $errors];
    }

    /**
     * Champ du club qui identifie un club de façon unique et message du refus.
     * Clé = colonne, valeur = code d'erreur stable et message.
     */
    public const IDENTITY_FIELDS = [
        'nom'           => ['code' => 'CLUB_NAME_TAKEN', 'message' => 'Un club porte déjà ce nom'],
        'numero_ffessm' => ['code' => 'CLUB_NUMBER_TAKEN', 'message' => 'Ce numéro de club est déjà enregistré pour un autre club'],
        'siret'         => ['code' => 'CLUB_SIRET_TAKEN', 'message' => 'Ce SIRET (ou N° TAHITI) est déjà enregistré pour un autre club'],
    ];

    /** Index UNIQUE (migration 014) → colonne contrôlée. */
    private const IDENTITY_INDEXES = [
        'uq_clubs_nom'    => 'nom',
        'uq_clubs_numero' => 'numero_ffessm',
        'uq_clubs_siret'  => 'siret',
    ];

    /**
     * Refus correspondant à une violation d'unicité MariaDB (création
     * simultanée), ou null si l'exception n'en est pas une.
     *
     * @return array{code:string, message:string}|null
     */
    public static function identityConflictFromException(\Throwable $e): ?array
    {
        if (!$e instanceof PDOException || (string)$e->getCode() !== '23000') return null;
        // « for key 'uq_clubs_nom' » (MariaDB) ou « 'clubs.uq_clubs_nom' » (MySQL 8).
        foreach (self::IDENTITY_INDEXES as $index => $field) {
            if (strpos($e->getMessage(), "{$index}'") !== false) return self::IDENTITY_FIELDS[$field];
        }
        return null;
    }

    /** Vrai si la mise à jour modifie au moins un champ du club. */
    public static function differs(array $club, array $fields): bool
    {
        return self::changedFields($club, $fields) !== [];
    }

    /**
     * Champs réellement modifiés. Un numéro d'urgence égal à la valeur par
     * défaut ('18') alors que le club n'en a pas n'est pas une modification :
     * le front actuel renvoie le formulaire entier, pré-rempli avec ce repli.
     */
    public static function changedFields(array $club, array $fields): array
    {
        $out = [];
        foreach ($fields as $k => $v) {
            $old = (string)($club[$k] ?? '');
            $new = (string)($v ?? '');
            if ($k === 'urgence_defaut' && $old === '' && $new === self::DEFAULT_URGENCE) continue;
            if ($old !== $new) $out[$k] = $v;
        }
        return $out;
    }

    /** Représentation publique d'un club (sans marqueurs de reprise, dates ISO). */
    public static function publicClub(array $club): array
    {
        unset(
            $club['auto_created_for'], $club['deleted_at'], $club['retention_until'],
            $club['nom_unique'], $club['numero_unique'], $club['siret_unique']
        );
        foreach (['created_at', 'updated_at'] as $k) {
            if (array_key_exists($k, $club)) $club[$k] = SyncHelpers::toIso($club[$k]);
        }
        return $club;
    }
}
