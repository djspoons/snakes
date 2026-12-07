// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/*! Includes GoatCounter's count.js, https://github.com/arp242/goatcounter, under the ISC License:
 *  Copyright © Martin Tournoij <martin@arp242.net>
 *  Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
 *  granted, provided that the above copyright notice and this permission notice appear in all copies.
 *  THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
 *  IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
 *  INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
 *  AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
 *  PERFORMANCE OF THIS SOFTWARE. */

// Counts (spec section 16, issue 120): how the game is played, sent to GoatCounter with nothing about who played.
// A Count is a name and nothing else ('game-started', 'game-ended-round-4'). GoatCounter's own count.js
// (src/vendor/goatcounter/) sends it; this module decides whether and where to send, and what goes with it.
//
//   createCounts({ storage, preview, aid, onChange })
//     storage: localStorage, or null; preview: the Preview Build's pull request number, or null; aid: whether a
//     testing aid started this page. onChange() is called when the queue changes.
//   .count(name, { screen })  send a Count now, or queue it while offline. screen: send the screen's width too.
//   .on                       whether this page counts at all
//   .text()                   the line for Diagnostics mode: 'counting on · 3 queued', 'counting on' or 'counting off'
//
// Only the published game and its Preview Builds count, on GitHub Pages, and never with a testing aid. The game counts
// to GoatCounter's site 'snakes', a Preview Build to 'snakes-preview'. Offline, Counts wait in storage (at most
// MAX_QUEUED; later ones are dropped) and go when the connection comes back, or at the next launch online.

import './goatcounter-settings.js'; // before count.js, which reads it as it loads
import '../vendor/goatcounter/count.js';

export const GAME_HOST = 'djspoons.github.io';
export const MAX_QUEUED = 100;

// What count.js sends with each Count, cut down to what spec 16 allows: never the address's query string (q) or
// where the page was opened from (r), and the screen's width (s) only when asked. count.js builds every request
// through window.goatcounter.get_data (exposed for this since its v5), and has no setting for these.
const gc = window.goatcounter;
const allData = gc.get_data;
gc.get_data = (vars = {}) => {
  const data = allData(vars);
  delete data.q;
  delete data.r;
  if (!vars.screen) delete data.s;
  return data;
};

const valid = (c) => Array.isArray(c) && typeof c[0] === 'string' && typeof c[1] === 'boolean';

export function createCounts({ storage, preview = null, aid = false, onChange = () => {} }) {
  const on = location.hostname === GAME_HOST && !aid;
  const key = preview === null ? 'snakes.counts' : 'snakes.counts.preview';
  gc.endpoint = `https://${preview === null ? 'snakes' : 'snakes-preview'}.goatcounter.com/count`;
  const offline = () => navigator.onLine === false;

  // The queue: [name, screen] pairs, oldest first. Storage that throws or holds something else reads as empty.
  function read() {
    try {
      const q = JSON.parse(storage?.getItem(key) ?? '[]');
      return Array.isArray(q) ? q.filter(valid) : [];
    } catch {
      return [];
    }
  }
  function write(q) {
    try {
      if (q.length) storage?.setItem(key, JSON.stringify(q));
      else storage?.removeItem(key);
    } catch {
      // blocked storage: offline Counts are lost
    }
    onChange();
  }

  // Sessions are off for both sites (spec 16); no_session says so for each Count as well, so a repeat within 8 hours
  // still counts even if the setting is ever changed.
  function send([name, screen]) {
    try {
      gc.count({ path: name, event: true, no_session: true, screen });
    } catch {
      // count.js reads localStorage, which can throw: the Count is lost
    }
  }

  function flush() {
    if (offline()) return;
    const q = read();
    if (!q.length) return;
    write([]);
    for (const c of q) send(c);
  }
  if (on) {
    addEventListener('online', flush);
    flush();
  }

  return {
    get on() {
      return on;
    },
    count(name, { screen = false } = {}) {
      if (!on) return;
      if (!offline()) return send([name, screen]);
      const q = read();
      if (q.length < MAX_QUEUED) write([...q, [name, screen]]);
    },
    text() {
      if (!on) return 'counting off';
      const n = read().length;
      return n ? `counting on · ${n} queued` : 'counting on';
    },
  };
}
