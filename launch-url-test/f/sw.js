// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Variant F's service worker (scope launch-url-test/f/). Like the game's, it lets the Home Screen app open
// offline. It is far simpler: network first, falling back to what it last saw, so a page that changes on the
// server shows its newest copy whenever there's a network.
//
// The origin is shared with the game and other tests, so it only ever touches its own cache, CACHE, and never
// deletes another (issue 103).

const CACHE = 'launch-url-test-f';
const FILES = ['./', 'v1/', 'manifest.webmanifest', '../common.css', '../common.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    } catch (e) {
      // Offline. A launch's address carries the shared link's query, so match pages without it.
      const cached = await caches.match(request, { cacheName: CACHE, ignoreSearch: request.mode === 'navigate' });
      return cached || Response.error();
    }
  })());
});
