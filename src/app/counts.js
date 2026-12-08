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
//   createCounts({ preview, aid })
//     preview: the Preview Build's pull request number, or null; aid: whether a testing aid started this page.
//   .count(name, { screen })  send a Count, unless offline. screen: send the screen's width too.
//   .on                       whether this page counts at all
//   .text()                   the line for Diagnostics mode: 'counting on' or 'counting off'
//
// Only the published game and its Preview Builds count, on GitHub Pages, and never with a testing aid. The game counts
// to GoatCounter's site 'snakes', a Preview Build to 'snakes-preview'. A Count made offline is not sent, and not kept
// (issue 134 is for keeping them).

import './goatcounter-settings.js'; // before count.js, which reads it as it loads
import '../vendor/goatcounter/count.js';

export const GAME_HOST = 'djspoons.github.io';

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

export function createCounts({ preview = null, aid = false }) {
  const on = location.hostname === GAME_HOST && !aid;
  gc.endpoint = `https://${preview === null ? 'snakes' : 'snakes-preview'}.goatcounter.com/count`;

  return {
    get on() {
      return on;
    },
    // Offline, nothing tries the network (spec 10). Sessions are off for both sites (spec 16); no_session says so for
    // each Count as well, so a repeat within 8 hours still counts even if the setting is ever changed.
    count(name, { screen = false } = {}) {
      if (!on || navigator.onLine === false) return;
      try {
        gc.count({ path: name, event: true, no_session: true, screen });
      } catch {
        // count.js reads localStorage, which can throw: the Count is lost
      }
    },
    text() {
      return on ? 'counting on' : 'counting off';
    },
  };
}
