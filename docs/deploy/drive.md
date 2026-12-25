# Google Drive du club : mise en service

Le serveur dépose lui-même les fiches archivées dans le Drive relié par un
responsable (`backend/lib/ClubDrive.php`, `backend/bin/drive.php`). Tant que les
deux fichiers ci-dessous manquent, la fonction est masquée et l'ancienne copie
personnelle depuis le navigateur reste proposée.

## 1. Clé de chiffrement des jetons (une fois)

```bash
# Pi
openssl rand -base64 32 | sudo install -o root -g www-data -m 640 /dev/stdin /etc/dp-fede/drive.key
```

**Ne jamais la régénérer** : les Drive déjà reliés deviendraient illisibles et
chaque club devrait relier le sien (aucune fiche perdue pour autant).

## 2. Secret du client Google (une fois, par le propriétaire du projet)

1. [Console Google](https://console.cloud.google.com/apis/credentials), projet
   `api-project-813155202106`, client OAuth utilisé pour la connexion : copier
   ou créer un **secret du client**.
2. Vérifier que l'API Google Drive est activée et que l'écran de consentement
   est **« En production »** : en mode « Test », Google coupe l'accès au bout de
   [7 jours](https://developers.google.com/identity/protocols/oauth2#expiration).
3. Sur le Pi, coller le secret (il ne s'affiche pas), puis Entrée :

```bash
read -rs S && printf %s "$S" | sudo install -o root -g www-data -m 640 /dev/stdin /etc/dp-fede/google-client-secret; unset S
```

## 3. Relier le Drive

Écran **Club** → « Relier un Google Drive », par un responsable. Préférer le
compte Google du club : le Drive est délié si la personne qui l'a relié quitte
le club ou supprime son compte.

## Fonctionnement

- Cron toutes les deux minutes (`deploy/cron.example`), journal
  `/var/log/dp-fede-documents.log`. Un échec est réessayé après 1, 2, 4… minutes,
  au plus toutes les 6 heures, **sans jamais abandonner**.
- L'empreinte SHA-256 calculée par Google est comparée à celle de l'archive ; un
  nouvel essai retrouve le fichier déjà déposé au lieu d'en créer un second.
- Portée `drive.file` : l'application ne voit que ses propres fichiers.
- Recette sur base jetable, Google simulé : `deploy/recette-drive.php`.
