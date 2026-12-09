// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 8.10, the slot: which install steps a browser tab gets, from what the browser says it is (issues 142 and 143).
// Safari on an iPad or iPhone gets exact steps, other browsers there general ones; Android only where the page linked
// the manifest (Chrome, Edge, Samsung Internet), so the browser can install; a laptop, Firefox on Android and the Home
// Screen app get none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installGuide, INSTALL } from '../src/app/install.js';

const UA = {
  ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  ipadSafariMobile: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  ipadChrome: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1',
  iphoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15',
  ipadEdge: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/138.0.3351.83 Mobile/15E148 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 15; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
};

test('Safari on an iPad or iPhone gets the exact steps, an iPad asking for desktop sites included (spec 8.10)', () => {
  assert.equal(installGuide({ userAgent: UA.ipadSafari, maxTouchPoints: 5 }), 'ios-safari');
  assert.equal(installGuide({ userAgent: UA.ipadSafariMobile, maxTouchPoints: 5 }), 'ios-safari');
  assert.equal(installGuide({ userAgent: UA.iphoneSafari, maxTouchPoints: 5 }), 'ios-safari');
});

test('another browser on an iPad or iPhone gets the general steps (spec 8.10)', () => {
  for (const ua of [UA.ipadChrome, UA.iphoneFirefox, UA.ipadEdge]) assert.equal(installGuide({ userAgent: ua, maxTouchPoints: 5 }), 'ios-other', ua);
});

test('Android gets steps only where the browser can install from the manifest (spec 8.10, spec 10)', () => {
  assert.equal(installGuide({ userAgent: UA.androidChrome, maxTouchPoints: 5, canInstall: true }), 'android');
  assert.equal(installGuide({ userAgent: UA.androidFirefox, maxTouchPoints: 5, canInstall: false }), null);
});

test('a laptop, and the Home Screen app, get no steps (spec 8.10)', () => {
  assert.equal(installGuide({ userAgent: UA.macSafari, maxTouchPoints: 0 }), null);
  assert.equal(installGuide({ userAgent: UA.windowsChrome, maxTouchPoints: 0, canInstall: true }), null);
  assert.equal(installGuide({ userAgent: UA.ipadSafari, maxTouchPoints: 5, homeScreenApp: true }), null);
  assert.equal(installGuide({ userAgent: UA.androidChrome, maxTouchPoints: 5, canInstall: true, homeScreenApp: true }), null);
});

test('every set of steps ends with opening Snakes from the Home Screen (spec 8.10, issue 72 I4)', () => {
  for (const [guide, g] of Object.entries(INSTALL)) assert.match(g.steps.at(-1).html, /Home Screen/, guide);
});
