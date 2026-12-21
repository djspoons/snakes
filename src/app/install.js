// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Installing the game from a browser tab (spec 8.10, the slot; issues 142 and 143): which steps fit this browser, and
// the steps themselves. A page can't add itself to the Home Screen, so the title screen explains how; where the
// browser has its own install prompt (Chrome on Android), the install button opens that instead.
//
//   installGuide({ userAgent, maxTouchPoints, canInstall, homeScreenApp })
//     'ios-safari'  Safari on an iPad or iPhone: exact steps
//     'ios-other'   another browser on an iPad or iPhone (Chrome, Edge, Firefox…): general steps
//     'android'     a browser on Android that installs from the game's manifest (canInstall: it has
//                   BeforeInstallPromptEvent, so the page links one, spec 10): the browser's menu, or its own prompt
//     null          the Home Screen app already, a laptop, Firefox on Android, or anything not recognised: no steps
//   INSTALL[guide]  what the slot's button and the steps card say: { button, title, steps: [{ sym, html }] }, where
//                   sym names a drawing in symbols.js (the button to look for), or null
//
// Words are for anyone who can read, an older kid as well as a grown-up: short, one step to a line, naming the
// buttons the browser shows.

export function installGuide({ userAgent = '', maxTouchPoints = 0, canInstall = false, homeScreenApp = false } = {}) {
  if (homeScreenApp) return null;
  // An iPad asks for desktop sites by default, so its Safari says it's a Mac: a Mac has no touch screen.
  const apple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (apple) return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|Ddg\//.test(userAgent) ? 'ios-other' : 'ios-safari';
  if (/Android/.test(userAgent) && canInstall) return 'android';
  return null;
}

const OPEN_NOW = { sym: 'snakesIcon', html: 'Open <b>Snakes</b> from your Home Screen now.' };

export const INSTALL = {
  'ios-safari': {
    button: 'Add to Home Screen',
    title: 'Add Snakes to your Home Screen',
    steps: [
      { sym: 'share', html: 'Tap <b>Share</b> in Safari. It may be under <b>•••</b>.' },
      { sym: 'viewMore', html: 'Tap <b>View More</b>.' },
      { sym: 'addHome', html: 'Tap <b>Add to Home Screen</b>.' },
      { sym: null, html: 'Tap <b>Add</b>.' },
      OPEN_NOW,
    ],
  },
  'ios-other': {
    button: 'Add to Home Screen',
    title: 'Add Snakes to your Home Screen',
    steps: [
      { sym: 'share', html: 'Find <b>Share</b> in your browser’s menu, and tap it.' },
      { sym: 'addHome', html: 'Tap <b>Add to Home Screen</b>. It may be under <b>View More</b>.' },
      { sym: null, html: 'Tap <b>Add</b>.' },
      OPEN_NOW,
    ],
  },
  android: {
    button: 'Install',
    title: 'Install Snakes',
    steps: [
      { sym: 'menu', html: 'Tap the menu <b>⋮</b> at the top of your browser.' },
      { sym: 'addHome', html: 'Tap <b>Install app</b> or <b>Add to Home screen</b>.' },
      { sym: null, html: 'Tap <b>Install</b>.' },
      OPEN_NOW,
    ],
  },
};

// What installing gives the Player, said with the button (for now, keeping the Best Score).
export const INSTALL_WHY = 'Keep your Best Score!';
export const INSTALL_WHY_EGG = 'Save this egg and keep your Best Score!'; // the install steps from the egg page (spec 8.11)
// Once the browser's own prompt has installed the game: the last step.
export const INSTALL_DONE = 'Now open <b>Snakes</b> from your Home Screen!';
