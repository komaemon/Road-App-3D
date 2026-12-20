const APP_VERSION = 'v0.9.8';
const CACHE_REV = 'ghp1';
const CACHE_NAME = `road-display-3d-${APP_VERSION}-${CACHE_REV}`;
const CACHE_PREFIX = 'road-display-3d-';

const SCOPE_URL = self.registration.scope;
const resolveScopeUrl = (relativePath) => new URL(relativePath, SCOPE_URL).toString();

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
].map(resolveScopeUrl);

const NETWORK_FIRST_EXT_RE = /\.(?:html|js|mjs|css|json)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            fetch(url, { cache: 'no-cache' }).then((res) => {
              if (res && res.ok) {
                return cache.put(url, res.clone());
              }
              return undefined;
            }),
          ),
        ),
      )
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(SCOPE_URL)) return;

  const isNavigate = req.mode === 'navigate';
  const isCodeOrManifest = NETWORK_FIRST_EXT_RE.test(url.pathname);

  // Network-first for HTML navigation, JS, CSS, and manifest so updates never serve mismatched chunks
  if (isNavigate || isCodeOrManifest) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(req, clone))
              .catch(() => undefined);
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) => {
            if (cached) return cached;
            if (isNavigate) {
              return caches.match(resolveScopeUrl('./index.html'));
            }
            return new Response('', { status: 503, statusText: 'Service Unavailable' });
          }),
        ),
    );
    return;
  }

  // Cache-first with background revalidation for static image/icon/font assets
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(req, clone))
              .catch(() => undefined);
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
