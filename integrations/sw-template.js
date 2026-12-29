const VERSION = '__VERSION__';
const URLS = __URLS__;

const PRECACHE_PREFIX = 'hub-';
const PRECACHE = PRECACHE_PREFIX + VERSION;
const IMAGE_CACHE = 'preset-img-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PRECACHE).then((cache) => cache.addAll(URLS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/preset-img/')) {
    event.respondWith(presetImage(event));
  } else if (request.mode === 'navigate') {
    event.respondWith(navigation(request, url.pathname));
  } else {
    event.respondWith(asset(request));
  }
});

async function activate() {
  const names = await caches.keys();
  const stale = names.filter((name) => name.startsWith(PRECACHE_PREFIX) && name !== PRECACHE);
  await Promise.all(stale.map((name) => caches.delete(name)));
  await self.clients.claim();
}

// A Vary header from the host must not turn a precached file into a miss while offline.
async function precached(key) {
  const cache = await caches.open(PRECACHE);
  return cache.match(key, { ignoreVary: true });
}

async function presetImage(event) {
  const cache = await caches.open(IMAGE_CACHE);
  const hit = await cache.match(event.request);
  if (hit) return hit;

  const response = await fetch(event.request);
  if (response.ok) {
    // A full disk must not break the image that just arrived.
    event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
  }
  return response;
}

async function navigation(request, path) {
  let hit = await precached(path);
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  if (!hit && lastSegment !== '' && !lastSegment.includes('.')) hit = await precached(path + '/');
  if (hit) return hit;

  try {
    return await fetch(request);
  } catch {
    const notFound = await precached('/404');
    if (!notFound) return Response.error();
    return new Response(notFound.body, { status: 404, headers: notFound.headers });
  }
}

async function asset(request) {
  return (await precached(request)) ?? fetch(request);
}
