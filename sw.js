/* ========================================================
   Taskline service worker (FEAT PWA, issue #27)
   Makes the app load offline and lets phones install it.

   Rules:
   - The app's own files are kept in a cache, so the app opens
     with no internet. They refresh in the background when online.
   - Pages are fetched from the network first, so a new version
     shows as soon as the user is online; the cached copy is the
     fallback when offline.
   - Google Fonts are cached once they have been seen.
   - Anything else (Supabase login and sync, any POST) is never
     cached or touched, so account data is always live.
   Bump CACHE_VERSION whenever APP_SHELL changes.
   ======================================================== */

const CACHE_VERSION = 'taskline-v1';
const FONT_CACHE = 'taskline-fonts-v1';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

const APP_SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/theme.css',
  'css/style.css',
  'js/vendor/supabase.js',
  'js/config.js',
  'js/utils.js',
  'js/validation.js',
  'js/storage.js',
  'js/auth.js',
  'js/ui.js',
  'js/sync.js',
  'js/account.js',
  'js/app.js',
  'js/pwa.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

/**
 * Which rule applies to a request.
 * @param {{method: string, url: string, mode?: string}} request
 * @param {string} ownOrigin - e.g. https://user.github.io
 * @returns {'page'|'app-file'|'font'|'skip'}
 */
function routeFor(request, ownOrigin) {
  if (request.method !== 'GET') return 'skip';
  const url = new URL(request.url);
  if (url.origin === ownOrigin) return request.mode === 'navigate' ? 'page' : 'app-file';
  if (FONT_HOSTS.includes(url.hostname)) return 'font';
  return 'skip'; // Supabase and everything else: straight to the network
}

/** Saves the whole app shell. One missing file fails the install, on purpose. */
async function installShell(cacheStorage) {
  const cache = await cacheStorage.open(CACHE_VERSION);
  await cache.addAll(APP_SHELL);
}

/** Deletes caches from older versions of the app. */
async function removeOldCaches(cacheStorage) {
  const keep = [CACHE_VERSION, FONT_CACHE];
  const names = await cacheStorage.keys();
  await Promise.all(names.filter((name) => !keep.includes(name)).map((name) => cacheStorage.delete(name)));
}

/** Pages: network first so updates show, cached index.html when offline. */
async function networkFirstPage(request, cacheStorage, fetchFn) {
  const cache = await cacheStorage.open(CACHE_VERSION);
  try {
    const fresh = await fetchFn(request);
    if (fresh && fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch {
    // Offline: use the saved copy of this page, or the app's main page.
    return (await cache.match(request)) || (await cache.match('index.html'));
  }
}

/** App files and fonts: answer from the cache at once, refresh in the background. */
async function staleWhileRevalidate(request, cacheName, cacheStorage, fetchFn) {
  const cache = await cacheStorage.open(cacheName);
  const cached = await cache.match(request);
  const refresh = fetchFn(request)
    .then((fresh) => {
      if (fresh && (fresh.ok || fresh.type === 'opaque')) cache.put(request, fresh.clone());
      return fresh;
    })
    .catch(() => cached);
  return cached || refresh;
}

/**
 * Builds the answer for a request, or null to let the browser handle it.
 * @returns {Promise<Response>|null}
 */
function respond(request, ownOrigin, cacheStorage, fetchFn) {
  switch (routeFor(request, ownOrigin)) {
    case 'page': return networkFirstPage(request, cacheStorage, fetchFn);
    case 'app-file': return staleWhileRevalidate(request, CACHE_VERSION, cacheStorage, fetchFn);
    case 'font': return staleWhileRevalidate(request, FONT_CACHE, cacheStorage, fetchFn);
    default: return null;
  }
}

// Only runs inside a real service worker (not in the tests).
if (typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope) {
  self.addEventListener('install', (event) => {
    event.waitUntil(installShell(caches).then(() => self.skipWaiting()));
  });
  self.addEventListener('activate', (event) => {
    event.waitUntil(removeOldCaches(caches).then(() => self.clients.claim()));
  });
  self.addEventListener('fetch', (event) => {
    const answer = respond(event.request, self.location.origin, caches, fetch);
    if (answer) event.respondWith(answer);
  });
}

/* Lets the automated tests load this file in Node. Browsers skip this block. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CACHE_VERSION, FONT_CACHE, APP_SHELL, routeFor, installShell, removeOldCaches,
    networkFirstPage, staleWhileRevalidate, respond,
  };
}
