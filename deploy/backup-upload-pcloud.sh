#!/usr/bin/env bash
# Hook d'upload : copie chiffrée hors du Pi (pCloud), sept jours glissants.
#
# Réutilise l'outil commun des sauvegardes du Pi (/usr/local/lib/pi-backup/,
# sources : projet asus, pi/backup/) : même jeton pCloud, même clé publique age.
# Aucun secret ici ; la clé privée n'est pas sur le Pi.
#
#   sudo install -o root -g root -m 750 deploy/backup-upload-pcloud.sh /usr/local/sbin/dp-fede-backup-upload
#   /etc/dp-fede/backup.env : BACKUP_UPLOAD_HOOK=/usr/local/sbin/dp-fede-backup-upload
#
# Destination : sous-dossier « dp-fede » du dossier de sauvegarde. Noms cycliques,
# chaque envoi remplaçant celui de la semaine précédente (rien à purger) :
#   base        dp_fede-j<1-7>-<HH>h.sql.gz.age
#   fiches PDF  documents-j<1-7>.tgz.age
#
# Usage : dp-fede-backup-upload <dp_fede-AAAAMMJJ-HHMMSS.sql.gz | documents-AAAAMMJJ.tgz>
set -euo pipefail
umask 077

LIB="${PI_BACKUP_LIB_DIR:-/usr/local/lib/pi-backup}/pcloud-lib.sh"
SUBFOLDER="dp-fede"

die() { echo "ERREUR : $1" >&2; exit 1; }

file="${1:?chemin du fichier attendu}"
[[ -f "$file" ]] || die "fichier introuvable : $file"
[[ -r "$LIB" ]] || die "$LIB absent"
# shellcheck source=/dev/null
source "$LIB"

case "$(basename "$file")" in
  dp_fede-*.sql.gz) name="dp_fede-j$(date +%u-%H)h.sql.gz" ;;
  documents-*.tgz)  name="documents-j$(date +%u).tgz" ;;
  *) die "nom inattendu : $file" ;;
esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$file" "$work/$name"
encrypted="$(backup_encrypt "$work/$name")" || die "chiffrement impossible"

pcloud_load || die "identifiants pCloud absents"
PCLOUD_FOLDER_ID="$(pcloud_call createfolderifnotexists "folderid=${PCLOUD_FOLDER_ID}&name=${SUBFOLDER}" \
  | jq -er 'select(.result == 0) | .metadata.folderid')" || die "dossier pCloud ${SUBFOLDER} inaccessible"
id="$(pcloud_upload "$encrypted")" || die "envoi refusé par pCloud"

# L'empreinte distante doit être celle du fichier envoyé. Juste après un
# remplacement, pCloud peut encore renvoyer l'ancienne : quelques essais.
expected="$(sha256sum "$encrypted" | cut -d' ' -f1)"
remote=""
for delay in 0 2 4 8 16; do
  sleep "$delay"
  remote="$(pcloud_call checksumfile "fileid=${id}" | jq -er '.sha256')" || remote=""
  [[ "$remote" == "$expected" ]] && break
done
[[ "$remote" == "$expected" ]] || die "copie distante différente de l'original"
echo "pCloud : ${SUBFOLDER}/$(basename "$encrypted") vérifié"
