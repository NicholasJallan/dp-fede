<?php
declare(strict_types=1);

/** Accès Google refusé durablement (retiré, expiré) : le club doit relier de nouveau son Drive. */
final class DriveAccessLost extends RuntimeException {}

/**
 * Client Google Drive v3 minimal. Portée drive.file : l'application ne voit
 * que les fichiers qu'elle a créés. Les messages d'erreur ne contiennent
 * jamais de jeton.
 */
final class GoogleDrive
{
    public const SCOPE = 'https://www.googleapis.com/auth/drive.file';

    private const TOKEN_URL   = 'https://oauth2.googleapis.com/token';
    private const REVOKE_URL  = 'https://oauth2.googleapis.com/revoke';
    private const API_URL     = 'https://www.googleapis.com/drive/v3';
    private const UPLOAD_URL  = 'https://www.googleapis.com/upload/drive/v3/files';
    private const FOLDER_MIME = 'application/vnd.google-apps.folder';
    private const FILE_FIELDS = 'id,webViewLink,sha256Checksum';
    private const TIMEOUT_S   = 30;

    /** @var (callable(string, string, list<string>, string): array{0:int, 1:string})|null */
    private static $transport = null;

    /** Tests : remplace le réseau. fn(méthode, URL, en-têtes, corps) → [statut, corps]. */
    public static function useTransport(?callable $transport): void
    {
        self::$transport = $transport;
    }

    // ── Jetons ──────────────────────────────────────────────────────────────

    /**
     * Échange le code obtenu par la fenêtre Google (« postmessage » : adresse de
     * retour convenue du mode popup).
     * @return array{refresh_token: ?string, access_token: string, scope: string}
     */
    public static function exchangeCode(string $code): array
    {
        $data = self::token(['grant_type' => 'authorization_code', 'code' => $code, 'redirect_uri' => 'postmessage']);
        return [
            'refresh_token' => isset($data['refresh_token']) ? (string)$data['refresh_token'] : null,
            'access_token'  => (string)($data['access_token'] ?? ''),
            'scope'         => (string)($data['scope'] ?? ''),
        ];
    }

    public static function accessToken(string $refreshToken): string
    {
        $data = self::token(['grant_type' => 'refresh_token', 'refresh_token' => $refreshToken]);
        return (string)($data['access_token'] ?? '');
    }

    /** Retire l'accès chez Google ; sans effet si le jeton est déjà invalide. */
    public static function revoke(string $refreshToken): void
    {
        self::send('POST', self::REVOKE_URL, ['Content-Type: application/x-www-form-urlencoded'], http_build_query(['token' => $refreshToken]));
    }

    private static function token(array $params): array
    {
        $params += ['client_id' => (string)(Config::get('google')['client_id'] ?? ''), 'client_secret' => DriveSecrets::clientSecret()];
        [$status, $body] = self::send('POST', self::TOKEN_URL, ['Content-Type: application/x-www-form-urlencoded'], http_build_query($params));
        $data = json_decode($body, true);
        if ($status === 200 && is_array($data) && !empty($data['access_token'])) return $data;
        $error = is_array($data) && is_string($data['error'] ?? null) ? $data['error'] : "HTTP {$status}";
        if ($error === 'invalid_grant') throw new DriveAccessLost('Accès Google retiré ou expiré');
        throw new RuntimeException("Google refuse l'autorisation : {$error}");
    }

    // ── Fichiers ────────────────────────────────────────────────────────────

    public static function accountEmail(string $access): ?string
    {
        $email = self::api('GET', self::API_URL . '/about?fields=user(emailAddress)', $access)['user']['emailAddress'] ?? null;
        return is_string($email) ? $email : null;
    }

    /** Dossier de dépôt : celui connu s'il existe encore, sinon retrouvé par son nom, sinon créé. */
    public static function ensureFolder(string $access, string $name, ?string $knownId): string
    {
        if ($knownId !== null) {
            [$status, $body] = self::send('GET', self::API_URL . '/files/' . rawurlencode($knownId) . '?fields=id,trashed', self::auth($access));
            $known = json_decode($body, true);
            if ($status === 200 && is_array($known) && empty($known['trashed'])) return $knownId;
            if ($status !== 200 && $status !== 404) throw self::failure($status, $body);
        }
        $q     = sprintf("name='%s' and mimeType='%s' and trashed=false", self::escape($name), self::FOLDER_MIME);
        $found = self::firstFile($access, $q, 'id');
        if ($found !== null) return (string)$found['id'];
        $created = self::api('POST', self::API_URL . '/files?fields=id', $access, ['Content-Type: application/json'],
            (string)json_encode(['name' => $name, 'mimeType' => self::FOLDER_MIME], JSON_UNESCAPED_UNICODE));
        return (string)$created['id'];
    }

    /**
     * Dépose un PDF, une seule fois par $key : un nouvel essai après une réponse
     * perdue retrouve le fichier au lieu d'en créer un second.
     * @return array{id: string, link: string}
     */
    public static function putPdf(string $access, string $folderId, string $key, string $filename, string $pdf): array
    {
        $sha   = hash('sha256', $pdf);
        $query = sprintf("appProperties has { key='dp_doc' and value='%s' } and trashed=false", self::escape($key));
        $file  = self::firstFile($access, $query, self::FILE_FIELDS);
        if ($file === null) {
            $meta = ['name' => $filename, 'parents' => [$folderId], 'appProperties' => ['dp_doc' => $key]];
            $file = self::upload('POST', self::UPLOAD_URL, $access, $meta, $pdf);
        } elseif (($file['sha256Checksum'] ?? null) !== $sha) {
            $file = self::upload('PATCH', self::UPLOAD_URL . '/' . rawurlencode((string)$file['id']), $access, ['name' => $filename], $pdf);
        }
        if (!hash_equals($sha, (string)($file['sha256Checksum'] ?? ''))) {
            throw new RuntimeException('Empreinte du fichier déposé différente de l\'original');
        }
        return ['id' => (string)$file['id'], 'link' => (string)($file['webViewLink'] ?? '')];
    }

    private static function upload(string $method, string $url, string $access, array $meta, string $pdf): array
    {
        $boundary = 'dp-fede-' . bin2hex(random_bytes(12));
        $body = "--{$boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"
            . json_encode($meta, JSON_UNESCAPED_UNICODE)
            . "\r\n--{$boundary}\r\nContent-Type: application/pdf\r\n\r\n{$pdf}\r\n--{$boundary}--\r\n";
        return self::api($method, $url . '?uploadType=multipart&fields=' . self::FILE_FIELDS, $access,
            ["Content-Type: multipart/related; boundary={$boundary}"], $body);
    }

    private static function firstFile(string $access, string $query, string $fields): ?array
    {
        $data = self::api('GET', self::API_URL . '/files?pageSize=1&fields=' . rawurlencode("files({$fields})") . '&q=' . rawurlencode($query), $access);
        $file = $data['files'][0] ?? null;
        return is_array($file) ? $file : null;
    }

    /** @param list<string> $headers */
    private static function api(string $method, string $url, string $access, array $headers = [], string $body = ''): array
    {
        [$status, $raw] = self::send($method, $url, [...self::auth($access), ...$headers], $body);
        $data = json_decode($raw, true);
        if ($status < 200 || $status >= 300 || !is_array($data)) throw self::failure($status, $raw);
        return $data;
    }

    private static function failure(int $status, string $raw): RuntimeException
    {
        $error  = json_decode($raw, true)['error'] ?? null;
        $reason = is_array($error) ? (string)($error['message'] ?? '') : '';
        return new RuntimeException(mb_substr(trim("Google Drive, HTTP {$status} : {$reason}", ' :'), 0, 250));
    }

    /** @return list<string> */
    private static function auth(string $access): array
    {
        return ["Authorization: Bearer {$access}"];
    }

    private static function escape(string $value): string
    {
        return addcslashes($value, "\\'");
    }

    /**
     * @param list<string> $headers
     * @return array{0: int, 1: string}
     */
    private static function send(string $method, string $url, array $headers, string $body = ''): array
    {
        if (self::$transport !== null) return (self::$transport)($method, $url, $headers, $body);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT        => self::TIMEOUT_S,
            CURLOPT_PROTOCOLS_STR  => 'https',
        ]);
        if ($body !== '') curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        $raw = curl_exec($ch);
        if ($raw === false) throw new RuntimeException('Google injoignable : ' . curl_error($ch));
        return [(int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE), (string)$raw];
    }
}
