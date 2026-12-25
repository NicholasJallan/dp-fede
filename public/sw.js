// DP Assistant — Service Worker
//
// Stratégies par destination :
//   - App shell local (/, *.css, app.js, icônes) : cache-first, precache à l'install
//   - CDN tiers (fonts.googleapis.com, fonts.gstatic.com) : cache-first runtime
//   - /api/* : JAMAIS mis en cache par le SW (network-only). Le mode hors-ligne
//     des données est assuré par IndexedDB (src/offline/offline-store.js), propre à
//     l'utilisateur et purgé au logout. Un cache SW partagé servait des
//     réponses périmées, voire celles d'un autre compte sur un appareil commun.
//   - Reste : relais réseau explicite
//
// VERSION est remplacée au build par un hash du contenu de dist/ (build.js) :
// tout changement de fichier publié déclenche l'installation d'un nouveau SW.
const VERSION = '__SW_VERSION__';

const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

// Précache : app shell local. Toute requête à la racine du domaine doit
// pouvoir être servie depuis ce cache après install.
// Indispensables au démarrage : tous présents ou l'installation échoue (la
// version précédente, complète, continue de servir). app.js importe chunks/ :
// un seul morceau manquant hors ligne donnerait un écran blanc en mer.
// La dernière entrée est remplacée par la liste des morceaux (build.js).
const ESSENTIAL_URLS = ['/', '/index.html', '/inline-boot.js', '/styles.css', '/app.js', '__SW_CHUNKS__'];

const PRECACHE_URLS = [
  '/favicon.ico?v=2',
  '/favicon-16x16.png?v=2',
  '/favicon-32x32.png?v=2',
  '/apple-touch-icon.png?v=2',
  '/android-chrome-192x192.png?v=2',
  '/android-chrome-512x512.png?v=2',
  '/maskable-512x512.png?v=2',
  '/logo-ffessm.png',
  '/fonts/atkinson-italic-400-latin-ext.woff2',
  '/fonts/atkinson-italic-400-latin.woff2',
  '/fonts/atkinson-normal-400-latin-ext.woff2',
  '/fonts/atkinson-normal-400-latin.woff2',
  '/fonts/atkinson-normal-700-latin-ext.woff2',
  '/fonts/atkinson-normal-700-latin.woff2',
  '/fonts/jetbrains-mono-var-latin-ext.woff2',
  '/fonts/jetbrains-mono-var-latin.woff2',
  '/site.webmanifest',
];

// Origines CDN qu'on accepte de cacher en runtime (réponses opaques OK).
const CDN_ORIGINS = [
  // Google Fonts retiré : polices auto-hébergées (public/fonts/, précachées)
  // https://unpkg.com retiré : React/ReactDOM/Babel sont maintenant bundlés dans app.js
  // https://cdnjs.cloudflare.com retiré : jsPDF/html2canvas supprimés (PDF côté serveur via mPDF)
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(ESSENTIAL_URLS.map((url) => new Request(url, { cache: 'reload' })));
      // Ressources d'agrément (icônes, polices) : un échec isolé est toléré.
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }));
          } catch (err) {
            console.warn('[SW] precache miss', url, err.message);
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Purge sèche des anciens caches (dont les anciens caches « -api ») :
      // tout cache qui ne matche pas VERSION saute.
      const names = await caches.keys();
      await Promise.all(names.filter((n) => !n.startsWith(VERSION)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // mutations gérées par l'app (outbox)

  // Filtre défensif : seuls les schémas http(s) passent par le SW. Les
  // chrome-extension://, data:, blob: etc. font crasher new URL() ou
  // le clone côté cache.
  if (!req.url.startsWith('http')) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Same-origin
  if (url.origin === self.location.origin) {
    // API : network-only, laisse passer — l'app gère le hors-ligne via IndexedDB.
    if (url.pathname.startsWith('/api/')) return;
    event.respondWith(cacheFirst(req, SHELL_CACHE));
    return;
  }

  // Cross-origin CDN whitelistés
  if (CDN_ORIGINS.includes(url.origin)) {
    event.respondWith(cacheFirst(req, RUNTIME_CACHE));
    return;
  }

  // Reste (Maps, Open-Meteo, Drive, GIS) : on relaye explicitement vers le
  // réseau plutôt que de simplement « ne rien faire ». Certains navigateurs
  // (Chrome 120+ notamment) ont des comportements erratiques quand un SW
  // est enregistré mais ne traite pas un event — on a vu « Failed to fetch »
  // sur des fetch() cross-origin parfaitement valides. Le pass-through
  // explicite résout ce flou de manière déterministe.
  event.respondWith(fetch(req));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'GET_VERSION') {
    event.ports[0]?.postMessage({ version: VERSION });
  }
});

// Background Sync — déclenche le sync de l'outbox côté app au retour réseau.
// L'app enregistre le tag 'dp-outbox' via navigator.serviceWorker.ready.sync.register.
self.addEventListener('sync', (event) => {
  if (event.tag === 'dp-outbox') {
    event.waitUntil(notifyClients({ type: 'SYNC_TRIGGER', reason: 'background-sync' }));
  }
});

// ── Stratégies ───────────────────────────────────────────────────────────

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    // Fallback offline : si on cherchait du HTML, renvoyer la page d'accueil.
    if (req.destination === 'document') {
      const fallback = (await cache.match('/index.html')) || (await cache.match('/'));
      if (fallback) return fallback;
    }
    throw err;
  }
}

async function notifyClients(payload) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  clients.forEach((c) => c.postMessage(payload));
}
