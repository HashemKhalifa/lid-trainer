// App code and questions: network first so updates arrive, cache as offline fallback.
// Images never change: cache first. Everything, including Vite's hashed bundles named in index.html,
// is precached on install, so the app works offline from the second launch on.
const CACHE = 'lid-v4';
// Static files never differ by request headers, so ignore Vary (vite preview sends Vary: Origin and
// Vite's crossorigin bundle requests carry an Origin header the precache requests did not).
const MATCH = { ignoreSearch: true, ignoreVary: true };
const SHELL = ['./', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'data/questions.json', 'data/en.json'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    const html = await (await cache.match('./', MATCH)).text();
    await cache.addAll([...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map(m => m[1]));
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

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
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
      return (await cache.match(request, MATCH)) ?? Response.error();
    }
  })());
});
