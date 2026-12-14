/*
 * LifeQuest's web version works offline: the app is one page, served from the network when there is one (so
 * updates arrive at once) and from this cache when there is not. Registered only on https (GitHub Pages) and
 * localhost, never inside the Android app.
 */
// 3.0.5: the full app (app/) and Lite (lite/) share the site: each keeps its own cache, named by its place and its
// build (build.mjs writes the build in), and clears only its own old ones.
const PREFIX = 'lifequest:' + self.registration.scope + ':';
const CACHE = PREFIX + 'f4d597bd4b118453';
const FILES = ['./', './index.html', './manifest.webmanifest', './version.json', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(request)
    .then(response => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
      }
      return response;
    })
    .catch(() => caches.match(request, { cacheName: CACHE, ignoreSearch: true })
      .then(hit => hit || (request.mode === 'navigate' ? caches.match('./index.html', { cacheName: CACHE }) : undefined))));
});
