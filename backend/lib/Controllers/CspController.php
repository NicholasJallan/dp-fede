<?php
declare(strict_types=1);

/**
 * Rapports de violation CSP envoyés par le navigateur, sans session ni jeton :
 * débit limité par IP et corps borné (doublé par client_max_body_size, nginx).
 */
final class CspController
{
    private const MAX_BYTES = 8192;
    private const LOG_FILE  = '/var/log/dp-fede-csp.log';

    public static function report(Request $request): void
    {
        $declared = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($declared > self::MAX_BYTES) {
            self::reply(413);
        }
        // Lecture bornée (+1 octet pour détecter un corps chunked trop long).
        $raw = file_get_contents('php://input', false, null, 0, self::MAX_BYTES + 1);
        if (is_string($raw) && strlen($raw) > self::MAX_BYTES) {
            self::reply(413);
        }
        if (!$raw) {
            self::reply(204);
        }

        $report = json_decode($raw, true);
        if (!is_array($report)) {
            self::reply(400);
        }

        // Format Reporting API moderne : enveloppe { "csp-report": {...} } OU
        // tableau de reports [ { "body": {...}, "type": "csp-violation" } ].
        $entry = [
            'ts'         => date('c'),
            'ip'         => $_SERVER['REMOTE_ADDR'] ?? '',
            'user_agent' => substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 300),
            'report'     => $report,
        ];

        $logFile = self::LOG_FILE;
        // Best-effort : si pas writeable, on log via error_log standard.
        $line = json_encode($entry, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
        if (@file_put_contents($logFile, $line, FILE_APPEND | LOCK_EX) === false) {
            error_log('[CSP-REPORT] ' . $line);
        }

        self::reply(204);
    }

    private static function reply(int $status): never
    {
        http_response_code($status);
        exit;
    }
}
