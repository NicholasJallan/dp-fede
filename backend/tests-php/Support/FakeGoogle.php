<?php
declare(strict_types=1);

namespace DpFede\Tests\Support;

/**
 * Google simulé (jetons et Drive v3), branché par GoogleDrive::useTransport().
 * Utilisé par ClubDriveTest et par la recette sur MariaDB (deploy/recette-drive.php).
 */
final class FakeGoogle
{
    public const REFRESH = 'jeton-durable-secret';

    /** @var array<string, array{name: string, mimeType: string, doc: ?string, sha: ?string, trashed: bool}> */
    public array $files = [];
    /** @var list<string> */
    public array $calls = [];
    /** @var list<string> */
    public array $revoked = [];
    public ?string $refreshToken = self::REFRESH;
    public string $scope = 'openid ' . \GoogleDrive::SCOPE;
    public string $email = 'club@example.org';
    /** Pannes à venir : 'network' | 'http' | 'lost-reply' | 'corrupt', consommées par les envois de fichier. @var list<string> */
    public array $uploadFaults = [];
    public bool $accessRevoked = false;

    public function install(): self
    {
        \GoogleDrive::useTransport($this->handle(...));
        return $this;
    }

    /** @param list<string> $headers @return array{0: int, 1: string} */
    public function handle(string $method, string $url, array $headers, string $body): array
    {
        $path = (string)parse_url($url, PHP_URL_PATH);
        parse_str((string)parse_url($url, PHP_URL_QUERY), $query);
        $this->calls[] = "{$method} {$path}";
        if ($path === '/token') return $this->token($body);
        if ($path === '/revoke') {
            parse_str($body, $form);
            $this->revoked[] = (string)$form['token'];
            return [200, '{}'];
        }
        if (!in_array('Authorization: Bearer acces-temporaire', $headers, true)) return self::error(401, 'Invalid Credentials');
        if ($path === '/drive/v3/about') return self::json(['user' => ['emailAddress' => $this->email]]);
        if (str_starts_with($path, '/upload/')) return $this->upload($method, $path, $body);
        if ($path === '/drive/v3/files' && $method === 'POST') {
            return self::json(['id' => $this->add((string)json_decode($body, true)['name'], 'application/vnd.google-apps.folder', null, null)]);
        }
        if ($path === '/drive/v3/files') return $this->search((string)$query['q']);
        $file = $this->files[basename($path)] ?? null;
        return $file === null ? self::error(404, 'File not found') : self::json(['id' => basename($path), 'trashed' => $file['trashed']]);
    }

    /** @return list<string> noms des PDF présents */
    public function pdfNames(): array
    {
        return array_values(array_map(static fn(array $f): string => $f['name'], array_filter($this->files, static fn(array $f): bool => $f['doc'] !== null)));
    }

    private function token(string $body): array
    {
        parse_str($body, $form);
        if (($form['client_secret'] ?? '') === '') return [401, '{"error":"invalid_client"}'];
        if ($this->accessRevoked || ($form['refresh_token'] ?? self::REFRESH) !== self::REFRESH) return [400, '{"error":"invalid_grant"}'];
        $extra = $form['grant_type'] === 'authorization_code' && $this->refreshToken !== null ? ['refresh_token' => $this->refreshToken] : [];
        return self::json(['access_token' => 'acces-temporaire', 'scope' => $this->scope] + $extra);
    }

    private function search(string $q): array
    {
        $match = static function (array $f) use ($q): bool {
            if ($f['trashed']) return false;
            if (preg_match("/key='dp_doc' and value='([^']+)'/", $q, $m)) return $f['doc'] === $m[1];
            return preg_match("/name='([^']+)'/", $q, $m) === 1 && $f['name'] === $m[1] && $f['doc'] === null;
        };
        foreach ($this->files as $id => $f) {
            if ($match($f)) return self::json(['files' => [$this->describe($id)]]);
        }
        return self::json(['files' => []]);
    }

    private function upload(string $method, string $path, string $body): array
    {
        $fault = array_shift($this->uploadFaults);
        if ($fault === 'network') throw new \RuntimeException('Google injoignable : délai dépassé');
        if ($fault === 'http') return self::error(503, 'Backend Error');
        [, $metaPart, $pdfPart] = explode("\r\n\r\n", $body, 3) + ['', '', ''];
        $meta = json_decode(strtok($metaPart, "\r\n") ?: '', true);
        $pdf  = substr($pdfPart, 0, (int)strrpos($pdfPart, "\r\n--dp-fede-"));
        $sha  = hash('sha256', $fault === 'corrupt' ? $pdf . 'x' : $pdf);
        if ($method === 'PATCH') {
            $id = basename($path);
            $this->files[$id] = ['sha' => $sha, 'name' => $meta['name']] + $this->files[$id];
        } else {
            $id = $this->add($meta['name'], 'application/pdf', $meta['appProperties']['dp_doc'], $sha);
        }
        if ($fault === 'lost-reply') throw new \RuntimeException('Google injoignable : connexion coupée');
        return self::json($this->describe($id));
    }

    private function add(string $name, string $mime, ?string $doc, ?string $sha): string
    {
        $id = 'f' . (count($this->files) + 1);
        $this->files[$id] = ['name' => $name, 'mimeType' => $mime, 'doc' => $doc, 'sha' => $sha, 'trashed' => false];
        return $id;
    }

    private function describe(string $id): array
    {
        return ['id' => $id, 'webViewLink' => "https://drive.google.com/file/d/{$id}/view", 'sha256Checksum' => $this->files[$id]['sha']];
    }

    private static function json(array $data): array
    {
        return [200, (string)json_encode($data)];
    }

    private static function error(int $status, string $message): array
    {
        return [$status, (string)json_encode(['error' => ['code' => $status, 'message' => $message]])];
    }
}
