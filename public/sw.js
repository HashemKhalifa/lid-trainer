// App code and questions: network first so updates arrive, cache as offline fallback.
// Images never change: cache first. Everything, including Vite's hashed bundles named in index.html,
// is precached on install, so the app works offline from the second launch on.
const CACHE = 'lid-v5';
// Static files never differ by request headers, so ignore Vary (vite preview sends Vary: Origin and
// Vite's crossorigin bundle requests carry an Origin header the precache requests did not).
const MATCH = { ignoreSearch: true, ignoreVary: true };
const SHELL = ['./', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'data/questions.json', 'data/en.json'];
// The app root (/lid-trainer/), taken from where this worker lives rather than written down again.
const ROOT = new URL('./', self.location.href).pathname;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    const html = await (await cache.match('./', MATCH)).text();
    // Bundles are named absolutely (/lid-trainer/assets/…) since the router needs them at any depth.
    const bundles = [...html.matchAll(/(?:src|href)="([^"]*\/?assets\/[^"]+)"/g)].map(m => new URL(m[1], self.location.href).href);
    await cache.addAll(bundles);
    const { questions } = await (await cache.match('data/questions.json', MATCH)).json();
    await cache.addAll(questions.flatMap(q => q.img));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

/** Opening /lid-trainer/katalog or /lid-trainer/frage/21: every page of the app is the same shell. */
const isAppPage = (request, url) =>
  request.mode === 'navigate' && url.pathname.startsWith(ROOT) && !url.pathname.startsWith(`${ROOT}en/`);

/**
 * The printable PDFs (pdf/einbuergerungstest-<land>.pdf, about 2 MB each) are left to the browser: never precached,
 * never kept (a reader may ask for byte ranges, which a cache cannot answer), and offline a PDF link is not answered
 * with the app shell; the browser says it is offline instead.
 */
const isPdf = url => url.pathname.endsWith('.pdf');

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || isPdf(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (request.url.includes('/data/images/')) {
      const hit = await cache.match(request, MATCH);
      if (hit) return hit;
    }
    try {
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request, response.clone()));
      return response;
    } catch {
      // Offline: a deep link the cache has never seen still opens, from the cached shell.
      return (await cache.match(request, MATCH))
        ?? (isAppPage(request, url) ? await cache.match('./', MATCH) : undefined)
        ?? Response.error();
    }
  })());
});
