<?php
declare(strict_types=1);

namespace DpFede\Tests;

use DpFede\Tests\Support\RecordingPdo;
use PHPUnit\Framework\TestCase;

/** Auth::current — une session valide ne vaut que si son compte existe encore. */
final class AuthSessionTest extends TestCase
{
    private RecordingPdo $pdo;
    private string $sid;

    protected function setUp(): void
    {
        $this->pdo = RecordingPdo::install();
        $this->sid = str_repeat('a', 64);
        $_COOKIE['dp_session'] = $this->sid;
        // Expiration lointaine : pas de renouvellement glissant (pas d'en-tête Set-Cookie).
        $this->pdo->respond('/FROM sessions/', [['user_id' => 14, 'expires_at' => date('Y-m-d H:i:s', time() + 604800)]]);
    }

    protected function tearDown(): void
    {
        unset($_COOKIE['dp_session']);
        RecordingPdo::uninstall();
    }

    public function testSessionWithoutAccountIsRejected(): void
    {
        $this->pdo->respond('/FROM users/', []);
        $this->assertNull(\Auth::current());
    }

    public function testSessionWithAccountIsAccepted(): void
    {
        $this->pdo->respond('/FROM users/', [['id' => 2]]);
        $this->assertSame(2, (int)(\Auth::current()['id'] ?? 0));
    }
}
