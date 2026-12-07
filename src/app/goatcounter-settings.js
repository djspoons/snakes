// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// GoatCounter's settings, which count.js reads as it loads, so this module is imported just before it
// (src/app/counts.js). no_onload: count.js counts nothing by itself when the page loads; every Count is the game's
// own. no_events: it watches no clicks.
window.goatcounter = { no_onload: true, no_events: true };
