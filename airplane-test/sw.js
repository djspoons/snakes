// Airplane Mode control test: caches this one page at install and answers from that cache. It never makes a
// request of its own; only a page request it has no cached answer for goes to the network.
const CACHE = 'airplane-test-v1';
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.add('./')));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request, { cacheName: CACHE, ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
