// Retired (issue #103). The Power-ups look prototype used to install a copy of the game's service worker here,
// sharing the game's cache names, and that copy could delete the game's offline copy. This replaces it: once the
// browser fetches this file it takes over, removes the cached files under its own folder (power-ups/) and
// unregisters itself. It deletes no cache and touches no file outside this folder, so the game's offline copy
// stays. It has no fetch handler, so nothing is served from a cache meanwhile.
const SCOPE = self.registration.scope;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      try {
        for (const name of await caches.keys()) {
          if (!name.startsWith('snakes-game-')) continue;
          const cache = await caches.open(name);
          for (const req of await cache.keys()) if (req.url.startsWith(SCOPE)) await cache.delete(req);
        }
      } catch {
        // nothing to clean, or no access: unregistering is what matters
      }
      await self.registration.unregister();
    })(),
  );
});
