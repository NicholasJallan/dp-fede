#!/bin/bash
# Répétition de la fermeture d'un club sur une COPIE de la production (base
# jetable dp_recette_dives + copie des PDF), détruite à la fin. Sur le Pi, root :
#   sudo bash recette-fermeture.sh <dossier backend à tester> <club_id>
set -euo pipefail
APP=$1; CLUB=$2; DB=dp_recette_dives
TMP=$(mktemp -d /tmp/dp-recette-fermeture-XXXXXX); chmod 700 "$TMP"
trap 'mariadb -e "DROP DATABASE IF EXISTS $DB"; rm -rf "$TMP"' EXIT
mariadb -e "DROP DATABASE IF EXISTS $DB; CREATE DATABASE $DB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb-dump --single-transaction --skip-triggers dp_fede | mariadb "$DB"
mkdir "$TMP/docs"; cp -a /var/lib/dp-fede/documents/. "$TMP/docs/"
cat > "$TMP/config.php" <<PHP
<?php return ['db' => ['host' => 'localhost', 'name' => '$DB', 'user' => 'root', 'pass' => '', 'charset' => 'utf8mb4'],
  'app' => ['domain' => 'test'], 'documents' => ['path' => '$TMP/docs'], 'google' => ['client_id' => 'x']];
PHP
export DP_FEDE_CONFIG="$TMP/config.php"
q() { mariadb -N "$DB" -e "$1"; }
counts() { q "SELECT 'autres clubs', (SELECT COUNT(*) FROM dives WHERE club_id<>'$CLUB'), (SELECT COUNT(*) FROM divers WHERE club_id<>'$CLUB'), (SELECT COUNT(*) FROM sites WHERE club_id<>'$CLUB'), (SELECT COUNT(*) FROM club_members WHERE club_id<>'$CLUB'), (SELECT COUNT(*) FROM dive_documents WHERE club_id<>'$CLUB')"; }
BEFORE=$(counts); USERS=$(q "SELECT COUNT(*) FROM users WHERE google_sub IS NOT NULL")
php8.6 "$APP/bin/migrate.php"
[ "$(q "SHOW TABLES LIKE 'workspace%'")" = "" ] && echo "ok  tables retirées"
php8.6 "$APP/bin/close-club.php" --club="$CLUB"
php8.6 "$APP/bin/close-club.php" --club="$CLUB" --export="$TMP/export" --confirm
AFTER=$(counts)
echo "avant : $BEFORE"; echo "après : $AFTER"
[ "$BEFORE" = "$AFTER" ] || { echo "ÉCHEC : un autre club a changé"; exit 1; }
q "SELECT 'club fermé', deleted_at IS NOT NULL, retention_until, (SELECT COUNT(*) FROM dives WHERE club_id=c.id), (SELECT COUNT(*) FROM divers WHERE club_id=c.id), (SELECT COUNT(*) FROM dive_documents WHERE club_id=c.id), (SELECT COUNT(*) FROM club_members WHERE club_id=c.id) FROM clubs c WHERE id='$CLUB'"
echo "comptes avant : $USERS, après : $(q 'SELECT COUNT(*) FROM users')"
echo "sans club : $(q 'SELECT COUNT(*) FROM users u WHERE NOT EXISTS (SELECT 1 FROM club_members m WHERE m.user_id=u.id)')"
ls -l "$TMP/export" | awk '{print $5, $9}'
if php8.6 "$APP/bin/close-club.php" --club="$CLUB" >/dev/null 2>&1; then echo "ÉCHEC : second passage accepté"; exit 1; fi
echo "RECETTE FERMETURE OK"
