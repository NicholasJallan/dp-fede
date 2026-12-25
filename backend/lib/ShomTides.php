<?php
declare(strict_types=1);

/**
 * Marées du SHOM : port de référence le plus proche d'un site et horaires du
 * jour. Appels faits par le serveur (CORS et Referer imposés par le SHOM).
 */
final class ShomTides
{
    private const HARBORS_URL = 'https://services.data.shom.fr/x13f1b4faeszdyinv9zqxmx1/wfs'
        . '?service=WFS&version=1.0.0&srsName=EPSG:3857&request=GetFeature'
        . '&typeName=SPM_PORTS_WFS:liste_ports_spm_h2m&outputFormat=application/json';
    private const TIDES_URL = 'https://services.data.shom.fr/b2q8lrcdl4s04cbabsj4nhcb/hdm/spm/hlt';
    private const REFERER   = 'https://maree.shom.fr/';

    /** APCu est partagé entre tous les pools : clé préfixée. */
    private const CACHE_KEY = 'dp_fede:shom_harbors_v1';
    private const CACHE_TTL = 86400;

    /** Port sans prédiction de marée. */
    private const NOTA_NO_TIDE = 6;

    /**
     * @return array{harbor:string, date:string, tides:string}
     * @throws DomainException  aucune marée pour ce lieu ou ce jour (message destiné au DP)
     * @throws RuntimeException service indisponible (détail à journaliser)
     */
    public static function forDay(float $lat, float $lng, DateTimeImmutable $day): array
    {
        $harbor = self::nearestHarbor(self::harbors(), $lat, $lng)
            ?? throw new DomainException('Aucun port de référence SHOM trouvé à proximité');
        $date = $day->format('Y-m-d');
        $code = (string)$harbor['cst'];
        // Deux jours demandés pour couvrir les décalages horaires.
        $tides = self::fetch(self::TIDES_URL . '?' . http_build_query([
            'harborName'  => $code,
            'duration'    => 2,
            'date'        => $date,
            'utc'         => intdiv((int)$day->format('Z'), 3600),
            'correlation' => (int)($harbor['coeff'] ?? 1),
        ]))[$date] ?? null;
        if (!is_array($tides) || !$tides) throw new DomainException("Aucune marée trouvée pour le {$date}");
        $text = self::format($tides);
        if ($text === '') throw new DomainException("Aucune marée valide pour le {$date}");
        return ['harbor' => (string)($harbor['toponyme'] ?? $code), 'date' => $date, 'tides' => $text];
    }

    /**
     * Port le plus proche ayant des prédictions (distance en degrés carrés :
     * suffisante pour un classement).
     *
     * @param array<mixed> $features
     * @return array<string,mixed>|null
     */
    public static function nearestHarbor(array $features, float $lat, float $lng): ?array
    {
        $best     = null;
        $bestDist = PHP_FLOAT_MAX;
        foreach ($features as $feature) {
            $props = $feature['properties'] ?? [];
            if (($props['nota'] ?? 0) === self::NOTA_NO_TIDE || ($props['ut'] ?? null) === null) continue;
            $dist = ((float)($props['lat'] ?? 0) - $lat) ** 2 + ((float)($props['lon'] ?? 0) - $lng) ** 2;
            if ($dist < $bestDist) {
                $bestDist = $dist;
                $best     = $props;
            }
        }
        return $best;
    }

    /**
     * « PM 05h10 coef 70 (6.2m) · BM 11h31 (1.9m) »
     *
     * @param array<mixed> $tides lignes [type, "HH:MM", hauteur, coefficient ou "---"]
     */
    public static function format(array $tides): string
    {
        $parts = [];
        foreach ($tides as $tide) {
            if (!is_array($tide) || count($tide) < 3) continue;
            [$type, $time, $height] = array_map(strval(...), array_slice($tide, 0, 3));
            if ($type === 'tide.none' || $time === '--:--' || $height === '---') continue;
            $coef    = (string)($tide[3] ?? '');
            $parts[] = ($type === 'tide.high' ? 'PM ' : 'BM ') . str_replace(':', 'h', $time)
                . ($coef !== '---' && $coef !== '' ? " coef {$coef}" : '')
                . ' (' . number_format((float)$height, 1, '.', '') . 'm)';
        }
        return implode(' · ', $parts);
    }

    /** @return array<mixed> ports de référence, gardés un jour en mémoire partagée */
    private static function harbors(): array
    {
        $hasCache = extension_loaded('apcu') && apcu_enabled();
        $cached   = $hasCache ? apcu_fetch(self::CACHE_KEY) : false;
        if (is_array($cached)) return $cached;
        $harbors = self::fetch(self::HARBORS_URL)['features'] ?? [];
        if (!is_array($harbors) || !$harbors) throw new RuntimeException('Liste des ports SHOM vide ou invalide');
        if ($hasCache) apcu_store(self::CACHE_KEY, $harbors, self::CACHE_TTL);
        return $harbors;
    }

    /** @return array<mixed> */
    private static function fetch(string $url): array
    {
        if (!function_exists('curl_init')) throw new RuntimeException('curl non disponible sur ce serveur');
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            // Pool FPM de 4 workers : un SHOM lent ne doit pas les bloquer.
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_TIMEOUT        => 5,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_USERAGENT      => 'DP-Assistant/1.0',
            CURLOPT_HTTPHEADER     => ['Accept: application/json', 'Referer: ' . self::REFERER],
        ]);
        $body = curl_exec($ch);
        if (!is_string($body)) throw new RuntimeException('Erreur réseau SHOM : ' . curl_error($ch));
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($code !== 200) throw new RuntimeException("Service SHOM indisponible (HTTP {$code})");
        $data = json_decode($body, true);
        if (!is_array($data)) throw new RuntimeException('Réponse SHOM invalide (JSON corrompu)');
        return $data;
    }
}
