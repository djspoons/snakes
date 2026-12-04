// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Start-up times, for Diagnostics mode (spec section 14, issue 108): when each step of this launch happened, in
// milliseconds since the launcher opened, so a slow start on the iPad can be traced to its step. The launcher
// (src/launcher/index.html) leaves its own steps in sessionStorage before it opens this version; this page adds its
// own. Without the launcher (the dev server), times count from this page's opening.

const KEY = 'snakes.startup';

// The lines Diagnostics mode shows, from the launcher's record (or null) and this page's steps.
//   launcher: { origin, nav: { workerStart, responseEnd }, marks: [[what, ms since origin]] }, as the launcher wrote it
//   page: { origin, nav, script, marks }: nav and script are this page's and main.js's timing records (or null),
//         marks are [what, ms since origin]
//   app: 'Home Screen app' or 'browser'; online: whether the device was online
export function startupLines({ launcher, page, app, online }) {
  if (!(launcher?.origin <= page.origin)) launcher = null; // a record from after this page opened is another launch's
  const zero = launcher ? launcher.origin : page.origin;
  const rows = []; // [group, what, absolute ms]
  const add = (group, what, at) => rows.push([group, what, at]);
  // A file's timing record: when its service worker started (if one answered) and when it had arrived.
  const fetched = (group, prefix, entry, origin) => {
    if (!entry) return;
    if (entry.workerStart > 0) add(group, `${prefix}service worker started`, origin + entry.workerStart);
    if (entry.responseEnd > 0) add(group, `${prefix}arrived`, origin + entry.responseEnd);
  };
  if (launcher) {
    fetched('Launcher', '', launcher.nav, zero);
    for (const [what, t] of launcher.marks) add('Launcher', what, zero + t);
  }
  add('Page', 'opened', page.origin);
  fetched('Page', '', page.nav, page.origin);
  if (page.nav?.domInteractive > 0) add('Page', 'read', page.origin + page.nav.domInteractive);
  if (page.script?.startTime > 0) add('Page', 'main.js requested', page.origin + page.script.startTime);
  if (page.script?.responseEnd > 0) add('Page', 'main.js arrived', page.origin + page.script.responseEnd);
  for (const [what, t] of page.marks) add('Page', what, page.origin + t);

  const ms = (at) => Math.round(at - zero);
  const first = rows.find(([, what]) => what === 'first frame drawn');
  const lines = [
    'Start-up, this launch',
    `${app} · ${online ? 'online' : 'offline'}`,
    first ? `${ms(first[2])} ms to the first frame` : 'no frame drawn yet',
  ];
  if (!launcher) lines.push('(no launcher: from the page opening)');
  for (const group of ['Launcher', 'Page']) {
    const steps = rows.filter((r) => r[0] === group).sort((a, b) => a[2] - b[2]);
    if (steps.length) lines.push(group, ...steps.map(([, what, at]) => `${String(ms(at)).padStart(6)}  ${what}`));
  }
  return lines;
}

// Reads the launcher's record (and removes it, so a later page load reads only its own launch's) and starts this
// page's. mark(what) notes a step now; text() is the readout.
export function createStartup() {
  let launcher = null;
  try {
    launcher = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
  } catch {}
  const origin = performance.timeOrigin || performance.timing.navigationStart;
  const marks = [];
  return {
    mark(what) {
      marks.push([what, performance.now()]);
    },
    text() {
      const script = performance.getEntriesByType('resource').find((e) => /\/main\.js$/.test(new URL(e.name).pathname));
      return startupLines({
        launcher,
        page: { origin, nav: performance.getEntriesByType('navigation')[0] ?? null, script: script ?? null, marks },
        app: navigator.standalone ? 'Home Screen app' : 'browser',
        online: navigator.onLine !== false,
      }).join('\n');
    },
  };
}
