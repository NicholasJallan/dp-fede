<?php
declare(strict_types=1);

/** PDF à la demande, sans archivage. */
final class PdfController
{
    /**
     * { dive_id, type: fiche | checklist }. Aucun HTML du client : mPDF résout les
     * adresses et chemins locaux (risque SSRF).
     */
    public static function fiche(Request $request): void
    {
        $body = $request->body();

        if (!isset($body['dive_id']) || !is_scalar($body['dive_id'])) Json::abort(400, 'dive_id requis');
        $type = in_array($body['type'] ?? 'fiche', DivePdf::TYPES, true) ? (string)($body['type'] ?? 'fiche') : 'fiche';

        // Plongée du club courant (anti-IDOR)
        $dive = DivePdf::loadForClub((string)$body['dive_id'], $request->clubId());
        if (!$dive) Json::abort(404, 'Plongée introuvable');

        try {
            $pdf = DivePdf::render($dive, $type, DivePdf::clubProfile($request->clubId()));
        } catch (\RuntimeException $e) {
            error_log('[dp-fede] PDF ' . $dive['id'] . ' : ' . $e->getMessage());
            Json::abort(500, 'Erreur de génération PDF');
        }
        PdfRender::stream($pdf, DivePdf::filename($dive, $type));
    }
}
