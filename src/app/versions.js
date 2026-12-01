// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The game page's side of versions and updates (docs/spec/v1.md section 10). The page is v<N>/index.html;
// the launcher one folder up opens it, and the service worker (launcher/sw.js) downloads new versions.
//
//   initVersions(version)  once at start: report the running version, check now and on every return to the app
//   checkNow()             check again (the end screen calls this)
//   onNewerReady(cb)       cb(newVersion) when a newer version is ready to play
//   playNewest()           a new Game (Play again, Start over): go to the newer version if one is ready (true), else false
//
// "Ready" means fully downloaded when there is a service worker, or just published in latest.json when there
// isn't one (Lockdown Mode), because then the launcher plays whatever latest.json names. Nothing here ever
// switches version by itself: only a new Game (through playNewest()) or a cold start of the launcher does.

let running = null; // this page's version number; stays null on the dev server ('dev')
let newer = null; // the newest version that is ready and newer than this one
const listeners = [];

export function initVersions(version) {
  if (typeof version !== 'number') return;
  running = version;
  document.documentElement.dataset.version = String(version); // for scripts/offline-check.mjs
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'snakes-newest') found(e.data.version);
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
    // Without one, like the prototype: a newer version in latest.json is ready.
    const res = await fetch('../latest.json', { cache: 'no-store' });
    found((await res.json()).version);
  } catch {
    // Offline or unreachable: say nothing, keep playing this version.
  }
}

export function onNewerReady(cb) {
  listeners.push(cb);
  if (newer !== null) cb(newer);
}

export function playNewest() {
  if (newer === null) return false;
  location.replace('../' + location.search); // the launcher opens the newest ready version
  return true;
}

function found(version) {
  const v = Number(version);
  if (!Number.isInteger(v) || v <= running || (newer !== null && v <= newer)) return;
  newer = v;
  document.documentElement.dataset.newerVersion = String(v); // for scripts/offline-check.mjs
  for (const cb of listeners) cb(v);
}
