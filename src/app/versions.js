// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The game page's side of versions and updates (docs/spec/v1.md section 10). The page is v<N>/index.html;
// the launcher one folder up opens it, and the service worker (launcher/sw.js) downloads new versions. The
// page's address shows the launcher's (src/index.html), so URLs here resolve from document.baseURI, which
// stays v<N>/.
//
//   initVersions(version)  once at start: report the running version, check now and on every return to the app
//   checkNow()             check again (the end screen calls this)
//   onNextVersion(cb)      cb(v) when a new Game would open version v instead of this one, cb(null) when it
//                          would stay in this one again (an offer withdrawn)
//   playNextVersion(hash)  a new Game (Play again, Start over), or the title screen taking an update: go to that version
//                          if there is one (true), else false. hash: the #fragment to take there, if not this page's
//
// The version a new Game opens is the one the launcher would open on a cold start: the newest fully downloaded
// version when there is a service worker, or the one latest.json names when there isn't (Lockdown Mode). It
// can be newer than this one (an update) or older (a rollback). Nothing here ever switches version by itself:
// main.js does, through playNextVersion(), on the title screen and at a new Game; and so does a cold start of the launcher.

let running = null; // this page's version number; stays null on the dev server ('dev')
let next = null; // the version a new Game would open, when it isn't this one
let fetches = 0; // latest.json requests made, so an answer to an earlier one can't undo a later one
const listeners = [];

export function initVersions(version) {
  if (typeof version !== 'number') return;
  running = version;
  document.documentElement.dataset.version = String(version); // for scripts/offline-check.mjs
  // Only from this page's own service worker, the launcher's sw.js one folder up. Another service worker on the
  // origin, such as the game's seen from a Preview Build (spec 14), tells about versions this page doesn't have.
  const own = new URL('../sw.js', document.baseURI).href;
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'snakes-newest' && e.source?.scriptURL === own) selected(e.data.version);
  });
  navigator.serviceWorker?.startMessages?.();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkNow();
  });
  addEventListener('online', checkNow); // the check skipped while offline
  checkNow();
}

export async function checkNow() {
  // Offline, don't try: iPadOS answers any network request in Airplane Mode with a "Turn off Airplane Mode"
  // alert (issue 26). Coming back online checks again.
  if (running === null || navigator.onLine === false) return;
  try {
    // With a service worker: it checks, downloads, then answers with a 'snakes-newest' message.
    // `ready` waits for it on the very first launch, while it is still installing.
    if (await navigator.serviceWorker?.getRegistration()) {
      const reg = await navigator.serviceWorker.ready;
      reg.active?.postMessage({ type: 'snakes-check', running });
      return;
    }
    // Without one, like the prototype: the launcher opens whatever latest.json names. Checks can overlap (a
    // return to the app, then the end screen); only the answer to the latest one counts.
    const ask = ++fetches;
    const res = await fetch('../latest.json', { cache: 'no-store' });
    const { version } = await res.json();
    if (ask === fetches) selected(version);
  } catch {
    // Offline or unreachable: say nothing, keep playing this version.
  }
}

export function onNextVersion(cb) {
  listeners.push(cb);
  if (next !== null) cb(next);
}

export function playNextVersion(hash = location.hash) {
  if (next === null) return false;
  // The launcher opens the selected version. Its address is usually the one this page already shows (src/index.html),
  // and going to an address that differs from this one at most in its #fragment would only scroll this page, so then
  // set the address and reload instead.
  const launcher = new URL('../', document.baseURI).href + location.search + hash;
  if (launcher.split('#')[0] === location.href.split('#')[0]) {
    if (launcher !== location.href) history.replaceState(history.state, '', launcher);
    location.reload();
  } else location.replace(launcher);
  return true;
}

// The service worker (or latest.json) says which version the launcher would open now. Nothing downloaded
// (null) offers nothing.
function selected(version) {
  const v = Number(version);
  const now = version !== null && Number.isInteger(v) && v > 0 && v !== running ? v : null;
  if (now === next) return;
  next = now;
  if (now === null) delete document.documentElement.dataset.nextVersion;
  else document.documentElement.dataset.nextVersion = String(now); // for scripts/offline-check.mjs
  for (const cb of listeners) cb(now);
}
