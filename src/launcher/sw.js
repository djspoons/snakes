// The service worker (published as game/sw.js, scope game/). It keeps versions on the iPad for offline play
// and downloads new ones in the background. Spec: docs/spec/v1.md section 10.
//
// Caches (the origin is shared with other projects, so it only ever touches names starting "snakes-game-"):
//   snakes-game-shell  the launcher and icons: served from the cache, refreshed in the background. Also the
//                      manifest, linked where the browser installs from one, and by older versions (a rollback can bring one back),
//                      and the Charm page, so a Charm link tapped offline still opens the game (spec 8.11).
//   snakes-game-v<N>   one version folder. It counts as fully downloaded only once its completion marker,
//                      v<N>/.complete, is in it. The marker is written last, after every file of the folder.
// latest.json is never cached: requests for it go straight to the network.
// Offline (navigator.onLine is false) it never tries the network on its own: iPadOS answers every such try in
// Airplane Mode with a "Turn off Airplane Mode" alert. Only page requests it has no cached answer for go out.

const PREFIX = 'snakes-game-';
const SHELL = PREFIX + 'shell';
const SHELL_FILES = ['index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'charm/egg/index.html'];
const BASE = self.registration.scope; // e.g. https://djspoons.github.io/snakes/game/
const url = (path) => new URL(path, BASE).href;
const cacheName = (v) => PREFIX + 'v' + v;
const marker = (v) => url(`v${v}/.complete`);
const offline = () => self.navigator.onLine === false;
const versionOf = (name) => {
  const m = /^snakes-game-v(\d+)$/.exec(name);
  return m ? Number(m[1]) : null;
};

self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Cache the shell and try a check (which downloads the published version). Being offline fails neither.
  e.waitUntil(cacheShell().catch(() => {}).then(check));
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// A game page says which version it's running and asks for a check (src/app/versions.js).
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'snakes-check') return;
  const running = Number(e.data.running);
  e.waitUntil(Number.isInteger(running) ? serial(() => cleanup(running)).then(check) : check());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(BASE)) return;
  const path = new URL(req.url).pathname.slice(new URL(BASE).pathname.length);
  const v = /^v(\d+)\/(.*)$/.exec(path);
  const file = path === '' || path.endsWith('/') ? path + 'index.html' : path; // a folder's address is its index.html
  if (v) e.respondWith(fromVersion(Number(v[1]), v[2] || 'index.html', req));
  else if (SHELL_FILES.includes(file)) e.respondWith(fromShell(e, file));
  // Anything else, latest.json included, goes to the network as usual.
});

// v<N>/… from that version's cache (ignoring ?switches), else the network.
async function fromVersion(v, file, req) {
  const hit = await caches.match(url(`v${v}/${file}`), { cacheName: cacheName(v), ignoreSearch: true });
  return hit || fetch(req);
}

// Shell files: the cached copy straight away, refreshed in the background; the network if there's no copy.
async function fromShell(e, file) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(url(file), { ignoreSearch: true });
  const fresh = () => fetch(url(file), { cache: 'no-store' }).then(async (res) => {
    if (res.ok) await cache.put(url(file), res.clone());
    return res;
  });
  if (!hit) return fresh();
  if (!offline()) e.waitUntil(fresh().catch(() => {}));
  return hit;
}

async function cacheShell() {
  const cache = await caches.open(SHELL);
  await cache.addAll(SHELL_FILES.map((f) => new Request(url(f), { cache: 'no-store' })));
}

// All cache work runs one job at a time, so a cleanup can never delete a download that is under way.
let queue = Promise.resolve();
function serial(job) {
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
}

// A check: if latest.json names a version that isn't fully downloaded, download it. Then tell every open page the newest fully downloaded version. Checks asked for while one is waiting share it.
let waiting = null;
function check() {
  waiting ||= serial(async () => {
    waiting = null;
    await update().catch(() => {}); // offline, or a failed download: try again at the next check
    await tellPages();
  });
  return waiting.catch(() => {});
}

async function update() {
  if (offline()) return;
  const res = await fetch(url('latest.json'), { cache: 'no-store' });
  const latest = Number((await res.json()).version);
  if (!Number.isInteger(latest) || latest < 1) return;
  // A failed download throws here, before anything below, so whatever was fully downloaded stays launchable.
  if (!(await downloaded()).includes(latest)) await download(latest);
  // Rolling back (latest.json edited to name an older version): once that version is fully downloaded, newer
  // versions stop counting as downloaded. An open page keeps its files; only its marker goes, so the launcher
  // stops choosing it.
  const open = await openVersions();
  for (const v of await downloaded()) {
    if (v <= latest) continue;
    if (open.has(v)) await (await caches.open(cacheName(v))).delete(marker(v));
    else await caches.delete(cacheName(v));
  }
}

// Download a whole version folder: files.json, then every file it lists, skipping the HTTP cache. Any
// failure throws the half-filled cache away. The marker goes in last.
async function download(v) {
  await caches.delete(cacheName(v)); // a partial left by an earlier, interrupted try
  const cache = await caches.open(cacheName(v));
  try {
    const get = async (file) => {
      const res = await fetch(url(`v${v}/${file}`), { cache: 'no-store' });
      if (!res.ok) throw new Error(`${file}: ${res.status}`);
      return res;
    };
    const files = await (await get('files.json')).json();
    for (const file of files) await cache.put(url(`v${v}/${file}`), await get(file));
    await cache.put(marker(v), new Response('complete'));
  } catch (err) {
    await caches.delete(cacheName(v));
    throw err;
  }
}

// When a page reports the version it runs: delete fully downloaded versions older than it, and partial
// downloads (none can be under way, see serial). Versions open in any page are kept, and so is the newest
// fully downloaded one, which the launcher opens: after a rollback it's older than a page still running.
async function cleanup(running) {
  const keep = await openVersions();
  keep.add(running);
  const list = await downloaded();
  if (list.length) keep.add(list[list.length - 1]);
  const done = new Set(list);
  for (const name of await caches.keys()) {
    const v = versionOf(name);
    if (v === null || keep.has(v)) continue;
    if (v < running || !done.has(v)) await caches.delete(name);
  }
}

// Versions whose cache holds the completion marker, oldest first.
async function downloaded() {
  const list = [];
  for (const name of await caches.keys()) {
    const v = versionOf(name);
    if (v !== null && (await caches.match(marker(v), { cacheName: name }))) list.push(v);
  }
  return list.sort((a, b) => a - b);
}

// Versions that some open page is showing right now (pages live at v<N>/).
async function openVersions() {
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const set = new Set();
  for (const p of pages) {
    const m = /^v(\d+)\//.exec(p.url.startsWith(BASE) ? p.url.slice(BASE.length) : '');
    if (m) set.add(Number(m[1]));
  }
  return set;
}

async function tellPages() {
  const list = await downloaded();
  const newest = list.length ? list[list.length - 1] : null;
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const p of pages) p.postMessage({ type: 'snakes-newest', version: newest });
}
