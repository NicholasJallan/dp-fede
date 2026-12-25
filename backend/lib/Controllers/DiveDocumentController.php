<?php
declare(strict_types=1);

/** PDF archivés d'une plongée (A322-72) : fiche de sécurité et check-list. */
final class DiveDocumentController
{
    public static function index(Request $request): void
    {
        $dive = self::diveOrAbort($request, false);
        Json::ok([
            'dive_id'    => $dive['id'],
            'status'     => $dive['documents_status'],
            'updated_at' => SyncHelpers::toIso($dive['documents_updated_at'] ?? null),
            'documents'  => DiveArchive::listForDive((string)$dive['id']),
        ]);
    }

    /** PDF (fiche | checklist), intégrité SHA-256 vérifiée. */
    public static function download(Request $request): void
    {
        $type = $request->param('type');
        if (!in_array($type, DivePdf::TYPES, true)) Json::abort(404, 'Type de document inconnu');
        $dive = self::diveOrAbort($request, false);
        try {
            $doc = DiveArchive::read((string)$dive['id'], $type);
        } catch (\RuntimeException $e) {
            error_log('[dp-fede] ' . $e->getMessage());
            Log::action('dive.document_unreadable', ['dive_id' => $dive['id'], 'type' => $type]);
            Json::abort(500, 'Document archivé illisible ou altéré : régénérer le document');
        }
        if ($doc === null) Json::abort(404, 'Document non disponible (statut : ' . ($dive['documents_status'] ?? 'aucun') . ')');
        Log::action('dive.document_downloaded', ['dive_id' => $dive['id'], 'type' => $type]);
        PdfRender::stream($doc['content'], DivePdf::filename($dive, $type));
    }

    /**
     * Régénère les deux PDF, seulement en cas d'échec ou de document manquant ou
     * altéré (sinon 409) : un document intègre n'est jamais remplacé.
     */
    public static function regenerate(Request $request): void
    {
        $dive = self::diveOrAbort($request, true);
        $res  = DiveArchive::regenerate($dive, new DateTimeImmutable('now'));
        if ($res['status'] === 'refused') Json::abort(409, $res['message'], $res['code']);
        if ($res['status'] !== 'ok') {
            Json::abort(500, 'Échec de la génération des documents (détail journalisé côté serveur)');
        }
        Json::ok([
            'dive_id'   => $dive['id'],
            'status'    => 'ok',
            'documents' => DiveArchive::listForDive((string)$dive['id']),
        ]);
    }

    /** @return array<string,mixed> plongée du club, sinon 404 (409 si elle doit être archivée et ne l'est pas) */
    private static function diveOrAbort(Request $request, bool $mustBeArchived): array
    {
        $dive = DiveStore::findActive(
            $request->param('id'),
            $request->clubId(),
            'id, club_id, status, site_nom, date_plongee, documents_status, documents_updated_at'
        );
        if (!$dive) Json::abort(404, 'Plongée introuvable');
        if ($mustBeArchived && $dive['status'] !== 'archived') {
            Json::abort(409, 'Les documents ne sont générés que pour une plongée archivée', 'DIVE_NOT_ARCHIVED');
        }
        return $dive;
    }
}
