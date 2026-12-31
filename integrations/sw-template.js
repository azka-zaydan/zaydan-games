const VERSION = '__VERSION__';
const URLS = __URLS__;
const PICTURES = __PRESET_IMAGES__;

const PRECACHE_PREFIX = 'hub-';
const PRECACHE = PRECACHE_PREFIX + VERSION;
const IMAGE_CACHE = 'preset-img-v1';

self.addEventListener('install', (event) => {
  // Past the browser's own cache, which can still have a page of the version before.
  const requests = URLS.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(PRECACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  // The page compares it with its own, to know whether it is of an earlier version.
  if (event.data?.type === 'VERSION') event.ports[0]?.postMessage(VERSION);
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
  await dropOldPictures();
  await self.clients.claim();
}

// A replaced picture has another name, so nothing asks for the old one any more.
async function dropOldPictures() {
  try {
    const cache = await caches.open(IMAGE_CACHE);
    const kept = new Set(PICTURES);
    const old = (await cache.keys()).filter(({ url }) => !kept.has(new URL(url).pathname));
    await Promise.all(old.map((request) => cache.delete(request, { ignoreVary: true })));
  } catch {
    // They only take up room, and the next version tries again.
  }
}

// A Vary header from the host must not turn a precached file into a miss while offline.
// A broken cache counts as a miss, so the network still gets its turn.
async function precached(key) {
  try {
    const cache = await caches.open(PRECACHE);
    return await cache.match(key, { ignoreVary: true });
  } catch {
    return undefined;
  }
}

async function presetImage(event) {
  let cache;
  try {
    cache = await caches.open(IMAGE_CACHE);
    // Asked for ahead of time by a fetch and shown by an image, whose headers differ: see `precached` for Vary.
    const hit = await cache.match(event.request, { ignoreVary: true });
    if (hit) return hit;
  } catch {
    cache = undefined;
  }

  const response = await fetch(event.request);
  if (cache && response.ok) {
    // A full disk must not break the image that just arrived.
    event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
  }
  return response;
}

async function navigation(request, path) {
  // A bare path starting with // would be read as another host.
  const key = self.location.origin + path;
  let hit = await precached(key);
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  if (!hit && lastSegment !== '' && !lastSegment.includes('.')) hit = await precached(key + '/');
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
