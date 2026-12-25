<?php
declare(strict_types=1);

/**
 * Lecture d'un fichier d'annuaire (CSV) : séparateur, ligne d'en-tête (qui peut
 * suivre un titre), section des invités de VPDive.
 *
 * L'export « Profil des membres » de VPDive commence par trois lignes de titre
 * et se termine par une section « Liste des invités au site ». Cette section le
 * fait reconnaître même si le profil n'a pas été choisi : la colonne CACI y est
 * une date de FIN de validité (docs/import-plongeurs.md).
 */
final class DiverImportFile
{
    /** Lignes non vides où chercher l'en-tête. */
    private const HEADER_SEARCH_ROWS = 10;

    /** Signatures des classeurs .xls (OLE2) et .xlsx (ZIP). */
    private const EXCEL_SIGNATURES = ["\xD0\xCF\x11\xE0", "PK\x03\x04"];

    /**
     * @return array{records: list<array{line:int, data:array<string,string>}>, profile: string, meta: array<string,mixed>}
     * @throws DomainException fichier illisible (message destiné à l'utilisateur)
     */
    public static function read(string $raw, string $profile): array
    {
        foreach (self::EXCEL_SIGNATURES as $signature) {
            if (str_starts_with($raw, $signature)) {
                throw new DomainException('Classeur Excel : l\'ouvrir puis l\'enregistrer au format CSV avant l\'import');
            }
        }
        [$text, $encoding] = DiverImport::decode($raw);
        ['separator' => $separator, 'rows' => $rows, 'header' => $header] = self::layout($text);
        if (!$rows) throw new DomainException('Fichier vide');

        [$members, $guests] = self::sections(array_slice($rows, $header + 1), $rows[$header]['cells']);
        if ($guests !== null && $profile === 'auto') $profile = 'vpdive';

        $columns = DiverImport::mapHeaders($rows[$header]['cells'], $profile);
        if ($columns['errors']) throw new DomainException(implode('; ', $columns['errors']));
        return [
            'records' => DiverImport::rowsToRecords($members, $columns['map']),
            'profile' => $profile,
            'meta'    => [
                'format'      => 'csv',
                'encoding'    => $encoding,
                'separator'   => $separator === "\t" ? 'tab' : $separator,
                'header_line' => $rows[$header]['line'],
                'guests'      => $guests ?? 0,
                'columns'     => ['recognized' => $columns['recognized'], 'ignored' => $columns['ignored']],
            ],
        ];
    }

    /**
     * Séparateur donnant l'en-tête le plus complet. Sans en-tête reconnu : la
     * première ligne, avec son séparateur le plus fréquent.
     *
     * @return array{separator: string, rows: list<array{line:int, cells: string[]}>, header: int}
     */
    private static function layout(string $text): array
    {
        $guess = DiverImport::detectSeparator(ltrim($text));
        $best  = ['separator' => $guess, 'rows' => DiverImport::parseCsv($text, $guess), 'header' => 0];
        $score = 0;
        foreach (array_unique([$guess, ';', ',', "\t"]) as $separator) {
            $rows = DiverImport::parseCsv($text, $separator);
            foreach (array_slice($rows, 0, self::HEADER_SEARCH_ROWS) as $i => $row) {
                $columns = DiverImport::mapHeaders($row['cells']);
                if ($columns['errors'] || count($columns['map']) <= $score) continue;
                $score = count($columns['map']);
                $best  = ['separator' => $separator, 'rows' => $rows, 'header' => $i];
            }
        }
        return $best;
    }

    /**
     * Membres, puis nombre d'invités (null si le fichier n'a pas cette section).
     *
     * @param list<array{line:int, cells: string[]}> $rows lignes après l'en-tête
     * @param string[] $header
     * @return array{list<array{line:int, cells: string[]}>, ?int}
     */
    private static function sections(array $rows, array $header): array
    {
        $rows  = array_values(array_filter($rows, static fn (array $row): bool => $row['cells'] !== $header));
        $title = array_find_key($rows, self::isGuestTitle(...));
        if ($title === null) return [$rows, null];
        return [array_slice($rows, 0, $title), count($rows) - $title - 1];
    }

    /** @param array{line:int, cells: string[]} $row */
    private static function isGuestTitle(array $row): bool
    {
        $filled = array_values(array_filter($row['cells'], static fn (string $cell): bool => $cell !== ''));
        return count($filled) === 1 && preg_match('/\bINVITES? AU SITE\b/', LevelMapper::fold($filled[0])) === 1;
    }
}
