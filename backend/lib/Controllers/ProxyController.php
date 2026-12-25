<?php
declare(strict_types=1);

/** Relais vers des services tiers. */
final class ProxyController
{
    /** Marées du SHOM : ?lat=&lng=&date=AAAA-MM-JJ (ou date et heure ISO). */
    public static function tides(Request $request): void
    {
        $coords = Validate::coordinates($request->query('lat'), $request->query('lng'));
        if ($coords === null) Json::abort(400, 'Coordonnées GPS manquantes ou invalides');
        $date = $request->query('date') ?? '';
        if ($date === '') Json::abort(400, 'Date manquante');
        $day = DateTimeImmutable::createFromFormat('!Y-m-d', substr($date, 0, 10), new DateTimeZone('Europe/Paris'));
        if ($day === false) Json::abort(400, 'Format de date invalide (attendu YYYY-MM-DD)');

        try {
            Json::ok(ShomTides::forDay((float)$coords[0], (float)$coords[1], $day));
        } catch (DomainException $e) {
            Json::abort(502, $e->getMessage());
        } catch (RuntimeException $e) {
            // Détail (hôte, erreur curl) dans le journal seulement.
            error_log('[dp-fede] proxy SHOM : ' . $e->getMessage());
            Json::abort(502, 'Service des marées (SHOM) indisponible : réessayez plus tard ou saisissez les horaires.');
        }
    }
}
