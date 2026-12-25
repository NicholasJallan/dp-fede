<?php
declare(strict_types=1);

// Bootstrap PHPUnit. Les classes de lib/ sont chargées par Composer (classmap) :
// après l'ajout d'une classe, relancer `composer dump-autoload`.
// Config est le vrai lib/Config.php : un test qui en a besoin fixe sa
// configuration par réflexion
// (`(new \ReflectionProperty(\Config::class, 'cfg'))->setValue(null, [...])`,
// cf. DiveArchiveDbTest), sinon /etc/dp-fede/config.php est lu.

require_once __DIR__ . '/../vendor/autoload.php';
