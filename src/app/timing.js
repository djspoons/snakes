// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The ?timing testing aid (spec section 14, issue 108): shows when each step of starting up happened, in
// milliseconds since the launcher was opened, so a slow start on the iPad can be traced to its step. The launcher
// (src/launcher/index.html) leaves its own steps in sessionStorage before it opens this version. Without the
// launcher (the dev server), times count from this page's opening. Nothing about the Game changes.

const KEY = 'snakes.timing';

// The page's navigation and its main.js, from the browser's own timing records: when the service worker started
// (if it answered), when the answer began and ended.
function fetched(who, entry, origin, add) {
  if (!entry) return;
  if (entry.workerStart > 0) add(`${who}: service worker started`, origin + entry.workerStart);
  if (entry.responseStart > 0) add(`${who}: answer begins`, origin + entry.responseStart);
  if (entry.responseEnd > 0) add(`${who}: answer ends`, origin + entry.responseEnd);
}

// Returns mark(what), which notes a step at the current time. Off unless the address has ?timing.
export function createTiming(on) {
  if (!on) return () => {};
  const here = performance.timeOrigin || performance.timing.navigationStart;
  const rows = []; // [what, absolute time in ms]
  const add = (what, at) => rows.push([what, at]);

  let launcher = null;
  try {
    launcher = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY); // a later page load reads only its own launcher's steps
  } catch {}
  // A launcher's steps from before this page started belong to it; anything else is stale.
  if (!(launcher?.origin <= here)) launcher = null;
  const zero = launcher ? launcher.origin : here;
  if (launcher) {
    fetched('Launcher', launcher.nav, zero, add);
    for (const [what, t] of launcher.marks) add(what, zero + t);
  }
  add('Page: opened', here);
  const nav = performance.getEntriesByType('navigation')[0];
  fetched('Page', nav, here, add);
  if (nav?.domInteractive > 0) add('Page: read', here + nav.domInteractive);
  const script = performance.getEntriesByType('resource').find((e) => /\/main\.js$/.test(new URL(e.name).pathname));
  fetched('main.js', script, here, add);

  const panel = document.createElement('div');
  panel.id = 'timing';
  panel.style.cssText =
    'position:fixed;z-index:7;left:calc(var(--sal) + 10px);top:calc(var(--sat) + 112px);max-width:calc(100vw - 20px);' +
    'padding:8px 10px;border-radius:10px;background:rgba(10,14,20,0.8);color:#c9d2dc;pointer-events:none;' +
    'font:600 12px/1.45 ui-monospace,Menlo,monospace;white-space:pre';
  const title = launcher ? 'ms since the launcher opened' : 'ms since this page opened (no launcher)';
  const online = navigator.onLine === false ? 'offline' : 'online';
  const app = navigator.standalone ? 'Home Screen app' : 'browser';
  const draw = () => {
    const lines = rows
      .slice()
      .sort((a, b) => a[1] - b[1])
      .map(([what, at]) => `${String(Math.round(at - zero)).padStart(6)}  ${what}`);
    panel.textContent = [`Timing: ${title} (${online}, ${app})`, ...lines].join('\n');
  };
  draw();
  document.body.append(panel);

  return (what) => {
    add(what, here + performance.now());
    draw();
  };
}
