# nginx de dp-fede

Fichiers sur le Pi : `/etc/nginx/sites-available/dp-fede` (généré depuis `deploy/nginx-dp-fede.conf`, contient
la clé Google Maps) + `/etc/nginx/snippets/dp-fede-security-headers.conf` (source :
`deploy/nginx-dp-fede-security-headers.conf`). Procédure de rechargement : `~/.claude/CLAUDE.md`.

## Clé Google Maps, injectée au service par nginx

`index.html` contient le placeholder `__GOOGLE_MAPS_API_KEY__` dans la balise `<script>` Maps. nginx le remplace
dans le bloc `location ~* \.(?:html|js|jsx|css)$` (c'est ce bloc qui sert le HTML, à cause de l'extension) :

```nginx
sub_filter '__GOOGLE_MAPS_API_KEY__' '<clé AIza…>';
sub_filter_once on;
```

Ne pas ajouter `sub_filter_types text/html;` (défaut ; nginx avertit « duplicate MIME type »). La clé vit
**uniquement** dans `/etc/nginx/sites-available/dp-fede` (640 root), jamais dans git ; le déploiement frontend
envoie le placeholder tel quel. Garde avant commit : `git grep -E 'AIza[0-9A-Za-z_-]{35}'` doit être vide.

Rotation (alerte Secret Scanning, compromission, audit) :

1. GCP Console → APIs & Services → Credentials : nouvelle clé restreinte (referrer
   `https://dp-fede.bullesenvalais.ch/*`, APIs Maps JS + Places), supprimer l'ancienne.
2. Sur le Pi : remplacer la valeur de la directive `sub_filter`, `sudo nginx -t && sudo systemctl reload nginx`.
3. `curl -s https://dp-fede.bullesenvalais.ch/ | grep AIza` renvoie la nouvelle clé. Aucun redéploiement frontend.

## CSP et en-têtes de sécurité

Le snippet est inclus au niveau `server` **et** dans chaque `location` qui pose ses propres `add_header`
(nginx ne les hérite pas sinon). Toute nouvelle API appelée par `fetch()` → l'ajouter à `connect-src` dans
`deploy/nginx-dp-fede-security-headers.conf`, puis réinstaller (`sudo install -m 644 …`, `nginx -t`, reload).
Sans ça, le navigateur dit seulement « Failed to fetch ».

- `connect-src` : `'self'`, `maps.googleapis.com`, `maps.gstatic.com`, `api.open-meteo.com`,
  `www.googleapis.com` (Drive), `oauth2.googleapis.com`, `accounts.google.com`, Google Fonts.
- `img-src` : `'self' data: blob:` + `*.googleapis.com`, `*.gstatic.com`, `*.google.com`,
  `*.googleusercontent.com`, `*.ggpht.com`.
- `worker-src 'self' blob:`, `manifest-src 'self'`, `form-action 'self'`, `frame-ancestors 'none'`.
- `Cross-Origin-Opener-Policy: same-origin-allow-popups` (popup Google Identity Services), HSTS preload,
  `Permissions-Policy` (geolocation `self` pour la météo).
- `sw.js` : `no-cache, no-store, must-revalidate` + `Service-Worker-Allowed: /` ; `site.webmanifest` : `no-cache`.
- Violations CSP : `/api/csp/report` → `/var/log/dp-fede-csp.log` (www-data, 640) ; à consulter régulièrement.

## Certificat

SAN partagé `www.bullesenvalais.ch` (site, dive, shop, dp-fede), certbot en **webroot** (`webroot_map` dp-fede →
`/var/www/html/dp-fede`) : le bloc port 80 doit servir `/.well-known/acme-challenge/` sans redirection.
Contrôle : `sudo certbot renew --cert-name www.bullesenvalais.ch --dry-run`.
