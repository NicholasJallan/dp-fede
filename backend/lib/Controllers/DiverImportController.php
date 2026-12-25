<?php
declare(strict_types=1);

/**
 * Import de l'annuaire (docs/import-plongeurs.md) : fichier multipart « file »,
 * JSON { csv } ou JSON { rows }. ?dry_run=1 : rapport sans écriture.
 */
final class DiverImportController
{
    public static function import(Request $request): void
    {
        RateLimit::hitOrAbort('import', 30, 3600, 'Trop d\'imports. Réessayez dans une heure.', 'u' . $request->userId());
        $isMultipart = stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'multipart/form-data') === 0;
        $params  = $isMultipart ? $_POST : $request->body();
        $dryRun  = !empty($request->query('dry_run')) || !empty($params['dry_run']);
        $profile = (string)($params['profile'] ?? $request->query('profile') ?? 'auto');
        if (!in_array($profile, DiverImport::PROFILES, true)) Json::abort(422, 'Profil d\'import inconnu (auto, vpdive)');
        ['records' => $records, 'profile' => $profile, 'meta' => $meta] = self::records($isMultipart, $params, $profile);
        $source = self::source($params, $profile);
        if (count($records) > DiverImport::MAX_ROWS) {
            Json::abort(413, 'Trop de lignes (' . DiverImport::MAX_ROWS . ' maximum par import)');
        }
        [$valid, $invalid, $warnings] = DiverImport::normalizeAll($records, $source, new DateTimeImmutable('today'));

        $existing = DiverImportPlan::fetchExisting($request->clubId());
        $plan     = DiverImportPlan::plan($valid, $existing);
        if (!$dryRun) DiverImportPlan::apply($plan, $existing, $request->clubId(), $request->userId());
        $report = DiverImportPlan::report($plan, $invalid, $warnings, $dryRun, ['profile' => $profile, 'source' => $source] + $meta);
        if (!$dryRun) {
            Log::action('divers.imported', [
                'club_id' => $request->clubId(), 'created' => $report['created'],
                'updated' => $report['updated'], 'errors' => count($report['errors']),
            ]);
        }
        Json::ok($report);
    }

    /** @param array<string,mixed> $params */
    private static function source(array $params, string $profile): string
    {
        $source = DiverImport::normalizeSource((string)($params['source'] ?? ($profile === 'vpdive' ? 'vpdive' : 'csv')));
        if ($source === null || $source === 'manuel') {
            Json::abort(422, 'Source invalide (lettres, chiffres, - et _ ; « manuel » est réservé)');
        }
        return $source;
    }

    /**
     * @param array<string,mixed> $params
     * @return array{records: list<array{line:int, data:array<string,mixed>}>, profile: string, meta: array<string,mixed>}
     *         lignes, profil retenu (un export VPDive est reconnu) et format lu
     */
    private static function records(bool $isMultipart, array $params, string $profile): array
    {
        if ($isMultipart || isset($params['csv'])) {
            $raw = $isMultipart ? self::uploadedFile() : (string)$params['csv'];
            if (strlen($raw) > DiverImport::MAX_BYTES) Json::abort(413, 'Fichier trop volumineux (1 Mo maximum)');
            try {
                return DiverImportFile::read($raw, $profile);
            } catch (DomainException $e) {
                Json::abort(422, $e->getMessage());
            }
        }
        if (isset($params['rows']) && is_array($params['rows'])) {
            return [
                'records' => DiverImport::jsonToRecords($params['rows'], $profile),
                'profile' => $profile,
                'meta'    => ['format' => 'json'],
            ];
        }
        Json::abort(422, 'Fournir un fichier CSV (multipart « file »), { "csv": "…" } ou { "rows": [ … ] }');
    }

    private static function uploadedFile(): string
    {
        $f = $_FILES['file'] ?? null;
        if (!is_array($f) || ($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file((string)$f['tmp_name'])) {
            $code = is_array($f) ? (int)($f['error'] ?? 0) : UPLOAD_ERR_NO_FILE;
            Json::abort($code === UPLOAD_ERR_INI_SIZE || $code === UPLOAD_ERR_FORM_SIZE ? 413 : 422,
                'Fichier CSV manquant ou invalide (champ « file »)');
        }
        if ((int)$f['size'] > DiverImport::MAX_BYTES) Json::abort(413, 'Fichier trop volumineux (1 Mo maximum)');
        $raw = file_get_contents((string)$f['tmp_name']);
        if ($raw === false) Json::abort(422, 'Lecture du fichier impossible');
        return $raw;
    }
}
