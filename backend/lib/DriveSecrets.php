<?php
declare(strict_types=1);

/**
 * Secrets du dépôt Google Drive, dans deux fichiers du serveur (root:www-data,
 * 640), jamais dans le dépôt ni dans la base :
 *   /etc/dp-fede/drive.key             clé de chiffrement des jetons (32 octets, base64)
 *   /etc/dp-fede/google-client-secret  secret du client OAuth (console Google)
 * Sans eux, la fonction est simplement indisponible (configured() = false).
 */
final class DriveSecrets
{
    private const KEY_FILE    = 'drive.key';
    private const SECRET_FILE = 'google-client-secret';
    private const CIPHER      = 'aes-256-gcm';
    private const IV_BYTES    = 12;
    private const TAG_BYTES   = 16;

    private static ?string $dir = null;

    /** Tests : autre dossier que celui de la configuration. */
    public static function useDirectory(?string $dir): void
    {
        self::$dir = $dir;
    }

    public static function configured(): bool
    {
        return self::read(self::SECRET_FILE) !== null && self::key() !== null;
    }

    public static function clientSecret(): string
    {
        return self::read(self::SECRET_FILE) ?? throw new RuntimeException('Secret du client Google absent');
    }

    /** Jeton chiffré, lié au club : illisible s'il est recopié sur un autre club. */
    public static function encrypt(string $plain, string $clubId): string
    {
        $iv     = random_bytes(self::IV_BYTES);
        $tag    = '';
        $cipher = openssl_encrypt($plain, self::CIPHER, self::requireKey(), OPENSSL_RAW_DATA, $iv, $tag, $clubId, self::TAG_BYTES);
        if ($cipher === false) throw new RuntimeException('Chiffrement du jeton impossible');
        return $iv . $tag . $cipher;
    }

    public static function decrypt(string $stored, string $clubId): string
    {
        $plain = strlen($stored) <= self::IV_BYTES + self::TAG_BYTES ? false : openssl_decrypt(
            substr($stored, self::IV_BYTES + self::TAG_BYTES),
            self::CIPHER,
            self::requireKey(),
            OPENSSL_RAW_DATA,
            substr($stored, 0, self::IV_BYTES),
            substr($stored, self::IV_BYTES, self::TAG_BYTES),
            $clubId
        );
        if ($plain === false) throw new RuntimeException('Jeton Google illisible (clé changée ?)');
        return $plain;
    }

    private static function requireKey(): string
    {
        return self::key() ?? throw new RuntimeException('Clé de chiffrement Drive absente');
    }

    private static function key(): ?string
    {
        $raw = self::read(self::KEY_FILE);
        $key = $raw === null ? false : base64_decode($raw, true);
        return $key !== false && strlen($key) === 32 ? $key : null;
    }

    private static function read(string $name): ?string
    {
        $path = (self::$dir ?? dirname(Config::path())) . '/' . $name;
        if (!is_file($path) || !is_readable($path)) return null;
        $value = trim((string)file_get_contents($path));
        return $value === '' ? null : $value;
    }
}
