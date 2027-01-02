// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The ?screen=<name> testing aid (spec section 14): opens the real game page straight into one screen and
// holds it there, so a grown-up can check every screen on a device without playing to it. Nothing moves on
// by itself (no clear, death or time out ends the Round, no card leads to the next Round) and touches on the
// game do nothing. A small picker in the corner steps through the screens (◀ ▶, or the list); &bar=0 hides
// it. scripts/screens.mjs screenshots every screen here at several iPad sizes.
//
// Each screen names the Round it opens in and a `show(g)` that sets it up, where g is the game page's hook
// from src/app/main.js (world, cur, game, screens, renderer, title, play, pause, freeze, holdClock, everyFrame).
// `settle` is how long, in seconds, its animations take to come to rest (for screenshots).

import { roundPoints, LIFE_EVERY } from '../logic/game.js';
import { spawnFood, REMAINS } from '../logic/world.js';
import { SP, BITE_DEATH, SIZE_FROM, FOOD_R, radiusFor, bodyLength, headRadius } from '../logic/rules.js';
import { charmLink } from '../logic/charms.js';
import { KINDS } from '../logic/power-ups.js';

const best = (score, round) => ({ score, round });
// Friends' eggs for the shelf (spec 8.11): n of them, in a spread of colors, oldest first.
const EGG_COLORS = ['ff5d8f', '4cc9f0', '7bd389', 'ff8c42', '8b7bff', '2ec4b6', 'ffd23f', 'f2f2f2', 'ff4d4d', '9ad1ff'];
const friends = (n) => Array.from({ length: n }, (_, i) => ({ color: EGG_COLORS[i % EGG_COLORS.length], tag: `fr${String(i).padStart(4, '0')}` }));
// The Player's own egg (spec 8.11), and a shelf of n friends' eggs with it (the Best below has unlocked it).
const OWN = { color: '4cc9f0', tag: 'myegg1' };
const shelf = (n, own = OWN) => ({ own, received: friends(n), unlock: own === null, paste: true });
const appTitle = (g, n, own = OWN) => g.title(best(1234, 9), null, shelf(n, own));
const noBest = { score: 0, round: 0 };

// The card scoreRound() in main.js shows: for a clear in `time` seconds, or a Special Round's end ('bell', or
// 'died' after `time` seconds) with the Snake `grown` Lengths past its Start Length. A Round that's a multiple of
// LIFE_EVERY earns a Life, as it would in play (spec 6.5).
function scored(g, outcome, time, grown) {
  g.play(12);
  g.freeze();
  const c = g.cur;
  const length = c.special ? c.r.startLength + grown : c.r.goalLength;
  const points = roundPoints(c, outcome, time, length);
  const before = 160 * (c.n - 1);
  const earned = c.n % LIFE_EVERY === 0 ? 1 : 0;
  g.screens.updateStrip(length, c.limit ? c.limit - time : null);
  if (outcome !== 'died') g.renderer.sparkle(g.world);
  g.screens.celebrate({ c, outcome, time, points, before, after: before + points.total, lives: g.game.lives + earned, earned });
}

// The "life lost" card lifeLost() in main.js shows, after a death (or with o.timeout, a time out) at o.progress of the
// way to the Goal Length, with o.lives Lives in reserve before it spends one.
function lost(g, o) {
  g.play(6);
  g.freeze();
  const c = g.cur;
  const length = Math.round(c.r.startLength + (c.r.goalLength - c.r.startLength) * o.progress);
  if (o.timeout) g.holdClock(0);
  g.screens.setLives(o.lives);
  g.screens.updateStrip(length, c.limit ? (o.timeout ? 0 : c.limit / 2) : null);
  g.screens.lifeLost({ start: c.r.startLength, goal: c.r.goalLength, length, timeout: !!o.timeout, lives: o.lives - 1 });
}

// Short Snakes, close up: the Player and four Bots, cut down as a Bite would (world.js, bite()) to Lengths
// from the shortest a Bite leaves (BITE_DEATH) up to SIZE_FROM, where Snakes start to grow wider. Each Bot is
// moved, trail and all, to a corner around the Player, so all five are on screen; then the world holds
// still, since its grids no longer match where the Bots are drawn. Short bodies are where the Slither's neck
// ramp and tail easing meet.
function shortSnakes(g) {
  const w = g.world;
  const corners = [[-220, -190], [220, -190], [-220, 190], [220, 190]];
  const bots = w.snakes.filter((s) => s.alive && !s.isPlayer).slice(0, corners.length);
  const cut = (s, L) => {
    s.L = L;
    s.r = radiusFor(L);
    s.trail.trim(Math.ceil(bodyLength(L) / SP) + 1);
  };
  cut(w.player, 5);
  [BITE_DEATH, 4, 7, SIZE_FROM].forEach((L, k) => {
    const s = bots[k];
    if (!s) return;
    cut(s, L);
    const dx = w.player.x + corners[k][0] - s.x, dy = w.player.y + corners[k][1] - s.y;
    const t = s.trail;
    for (let i = 0; i < t.n; i++) {
      t.xs[t.idx(i)] += dx;
      t.ys[t.idx(i)] += dy;
    }
    s.x += dx;
    s.y += dy;
    s.px += dx;
    s.py += dy;
  });
  g.freeze();
}

// A Snake crossing itself (spec 8.2): the Player's trail laid as a loop, so the stretch near its tail passes under
// its neck, past the collar, where the crossing bump lifts the neck over it. Then the world holds still.
function crossingSelf(g) {
  const p = g.world.player, t = p.trail;
  p.L = 120;
  p.r = radiusFor(p.L);
  const len = bodyLength(p.L), rho = len / 9.5, S = 2 * rho, turn = 1.5 * Math.PI * rho;
  const bx = -Math.cos(p.angle), by = -Math.sin(p.angle), nx = by, ny = -bx;
  const cx = p.x + bx * S + nx * rho, cy = p.y + by * S + ny * rho;
  // straight back from the head, three quarters of a circle, then straight across the first stretch
  const at = (d) => {
    if (d < S) return [p.x + bx * d, p.y + by * d];
    if (d < S + turn) {
      const th = (d - S) / rho;
      return [cx + rho * (-nx * Math.cos(th) + bx * Math.sin(th)), cy + rho * (-ny * Math.cos(th) + by * Math.sin(th))];
    }
    const e = d - S - turn;
    return [cx - bx * rho - nx * e, cy - by * rho - ny * e];
  };
  const n = Math.ceil(len / SP) + 2;
  t.n = 0;
  for (let i = n - 1; i >= 0; i--) t.push(...at((i + 1) * SP));
  p.px = p.x;
  p.py = p.y;
  g.freeze();
}

// The Player heading right and a little up, in a gentle wave, so a Part on its back is seen from the side (spec 8.2).
// Then the world holds still.
function sideways(g) {
  const p = g.world.player, t = p.trail;
  p.L = 60;
  p.r = radiusFor(p.L);
  p.angle = -0.3;
  const len = bodyLength(p.L), bx = -Math.cos(p.angle), by = -Math.sin(p.angle), nx = by, ny = -bx;
  const at = (d) => { const w = Math.sin((d / len) * Math.PI * 2) * p.r * 2.5; return [p.x + bx * d + nx * w, p.y + by * d + ny * w]; };
  const n = Math.ceil(len / SP) + 2;
  t.n = 0;
  for (let i = n - 1; i >= 0; i--) t.push(...at((i + 1) * SP));
  p.px = p.x;
  p.py = p.y;
  g.freeze();
}

// Food going into an open mouth (spec 8.2): the Player with Super Magnet, a short run of Food ahead of it, some
// already pulled in and bending toward the middle of the mouth. Then the world holds still.
function eatingFood(g) {
  const w = g.world, p = w.player, hr = headRadius(p), ca = Math.cos(p.angle), sa = Math.sin(p.angle);
  holdAbilities(g, (s) => s.isPlayer && { magnet: true });
  p.abilities.magnet = 7;
  for (const [ahead, side] of [[hr + FOOD_R + 6, 3], [hr + 30, -8], [hr + 55, 6], [hr + 85, -4], [hr + 120, 10]]) {
    spawnFood(w, { x: p.x + ca * ahead - sa * side, y: p.y + sa * ahead + ca * side }, 1);
  }
  // into the grid the mouth looks in, as the next step would put them
  w.foodGrid.clear();
  w.food.forEach((f, i) => f.alive && w.foodGrid.insert(i, f.x, f.y));
  g.freeze();
}

// The end screen, as endGame() in main.js shows it. o: what differs from a plain death in this Round.
function end(g, o) {
  g.play(o.playFor ?? 6);
  g.freeze();
  const c = g.cur;
  g.screens.showEnd({
    round: c.n,
    start: c.r.startLength,
    goal: c.r.goalLength,
    length: Math.round(c.r.startLength + (c.r.goalLength - c.r.startLength) * (o.progress ?? 0.6)),
    timeout: false,
    oldBest: o.best ?? noBest,
    best: o.best ?? noBest,
    newBest: false,
    ...o,
  });
}

// ---- Power-ups (spec 8.2): these screens put Power-ups where they show well (in place of the Round's own) and
// hold abilities on Snakes.

// Power-ups near the Player's Snake: [ahead, to the side, kind], in units, in the Snake's own frame.
function placePowerUps(g, list) {
  const p = g.world.player;
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  g.world.powerUps = list.map(([ahead, side, kind]) => ({ x: p.x + ca * ahead - sa * side, y: p.y + sa * ahead + ca * side, kind }));
  g.world.powerUpsDue = [];
}

// Keeps abilities going on the Snakes pick(s) names: { speed, magnet, bite, scales }, true or false per Snake. Held at 7 s
// left, past the 2 s warning, so they never blink.
function holdAbilities(g, pick) {
  g.everyFrame(() => {
    for (const s of g.world.snakes) {
      const a = pick(s);
      if (!a) continue;
      for (const k of KINDS) if (a[k]) s.abilities[k] = Math.max(s.abilities[k], 7);
    }
  });
}

// The Player's Snake with both abilities ending, over and over: Super Speed's last seconds, then Super Magnet's,
// then a pause with neither. The first goes at once, so the screenshot (taken 0.8 s in) has both abilities.
function loopEnding(g) {
  const p = g.world.player;
  const begin = () => {
    p.abilities.speed = 3.5; // the 2 s warning starts 1.5 s in …
    p.abilities.magnet = 6; // … and Super Magnet's 2.5 s after Super Speed's ends
  };
  begin();
  let wait = 0;
  g.everyFrame((dt) => {
    if (p.abilities.speed > 0 || p.abilities.magnet > 0) return;
    wait += dt;
    if (wait < 1.5) return;
    wait = 0;
    begin();
  });
}

export const SCREENS = [
  // ---- the title screen (spec 8.10), over Round 1's Arena. Play does nothing here.
  { name: 'title', round: 1, about: 'The title screen in a browser tab that can\'t install the game (a laptop): the slot is empty', show: (g) => g.title() },
  { name: 'title-install', round: 1, about: 'The title screen in Safari on an iPad: the slot offers to add it to the Home Screen', show: (g) => g.title(null, 'ios-safari') },
  { name: 'title-install-android', round: 1, about: 'The title screen in Chrome on Android: the slot offers to install it', show: (g) => g.title(null, 'android') },
  { name: 'title-install-steps', round: 1, about: 'The install steps for Safari on an iPad or iPhone', show: (g) => (g.title(null, 'ios-safari'), g.screens.showInstall('ios-safari')) },
  { name: 'title-install-steps-other', round: 1, about: 'The install steps for another browser on an iPad or iPhone', show: (g) => (g.title(null, 'ios-other'), g.screens.showInstall('ios-other')) },
  { name: 'title-install-steps-android', round: 1, about: 'The install steps for Android, before the browser offers its own prompt', show: (g) => (g.title(null, 'android'), g.screens.showInstall('android')) },
  { name: 'title-installed', round: 1, about: 'Installed by the browser\'s own prompt: the slot says to open it from the Home Screen', show: (g) => (g.title(null, 'android'), g.screens.installed()) },
  { name: 'title-best', round: 1, about: 'The title screen in the Home Screen app, with a Best Score', show: (g) => g.title(best(1234, 9)) },
  { name: 'title-best-big', round: 1, about: 'The title screen with a long Best Score (widths)', show: (g) => g.title(best(123456, 87)) },
  { name: 'title-about', round: 1, about: 'The About card open over the title screen', show: (g) => (g.title(), g.screens.showAbout()) },

  // ---- the settings card (spec 8.12)
  { name: 'settings', round: 1, about: 'The settings card, steering by "Follow my finger"', show: (g) => (g.title(), g.screens.setSteering('finger'), g.screens.showSettings()) },
  { name: 'settings-joystick', round: 1, about: 'The settings card, steering by "Joystick"', show: (g) => (g.title(), g.screens.setSteering('joystick'), g.screens.showSettings()) },

  // ---- Charms (spec 8.11): the shelf along the bottom of the title screen in the Home Screen app, and its cards
  { name: 'charm-shelf-empty', round: 1, about: 'The Home Screen app with the egg unlocked and no egg yet: the sparkling "You\'ve unlocked an egg!" ribbon under the Best, no shelf, and the paste button in the top-left corner, with its hint', show: (g) => appTitle(g, 0, null) },
  { name: 'charm-shelf-own', round: 1, about: 'The Player\'s own egg in its nest, and no friends\' eggs yet', show: (g) => appTitle(g, 0) },
  { name: 'charm-shelf', round: 1, about: 'Your own egg in its nest, and a few friends\' eggs, oldest on the left', show: (g) => appTitle(g, 5) },
  { name: 'charm-shelf-many', round: 1, about: 'A full shelf: your own egg, and the most friends\' eggs, overlapping, newest in front', show: (g) => appTitle(g, 40) },
  { name: 'charm-unlock', round: 1, about: 'The unlock card as it opens, on a random color: the egg, the knobs and the strips all show it, and Pick is ready', show: (g) => (appTitle(g, 0, null), g.screens.showUnlock()) },
  {
    name: 'charm-unlock-picked', round: 1, about: 'The unlock card with a color chosen on the rainbow slider: the egg takes it',
    show: (g) => (appTitle(g, 0, null), g.screens.showUnlock(), g.screens.showUnlockPicked(200, 0.42)),
  },
  {
    name: 'charm-keep', round: 1, about: '"Keep this color?": the egg, ↻ Pick again and a green ✓ Keep',
    show: (g) => (appTitle(g, 0, null), g.screens.showUnlock(), g.screens.showUnlockPicked(200, 0.42, true)),
  },
  { name: 'charm-your-egg', round: 1, about: '"Your egg!" after Keep: the egg, Close and a green Share', show: (g) => (appTitle(g, 0), g.screens.showYourEgg(OWN)) },
  { name: 'charm-link-copied', round: 1, about: 'Your egg\'s link copied, where there\'s no Share sheet: "Link copied" just above your egg, pointing at it', show: (g) => (appTitle(g, 3), g.screens.charmNote('copied')) },
  {
    name: 'charm-arrives', round: 1, about: 'A friend\'s egg arriving in the Home Screen app: its card, with only Add egg',
    show: (g) => (appTitle(g, 3), g.screens.showArrival(friends(4)[3])),
  },
  {
    name: 'charm-tab', round: 1, about: 'Safari on an iPad opened from a Charm link: the egg page, with no title screen behind it, and one big "Copy egg link" button',
    show: (g) => (g.title(null, 'ios-safari'), g.screens.showArrival(friends(1)[0], { tab: true, guide: 'ios-safari', page: true })),
  },
  {
    name: 'charm-tab-copied', round: 1, about: 'The egg page after "Copy egg link" copied the link: Open the Snakes app → Tap Paste link, and No Snakes app? Get Snakes',
    show: (g) => (g.title(null, 'ios-safari'), g.screens.showArrival(friends(1)[0], { tab: true, guide: 'ios-safari', page: true }), g.screens.charmLinkCopied()),
  },
  {
    name: 'charm-tab-byhand', round: 1, about: 'The egg page where copying failed: the link to copy by hand, then the two pictures',
    show: (g) => (
      g.title(null, 'ios-safari'),
      g.screens.showArrival(friends(1)[0], { tab: true, guide: 'ios-safari', page: true }),
      g.screens.charmLinkCopied(charmLink(friends(1)[0]))
    ),
  },
  {
    name: 'charm-tab-install', round: 1, about: 'The egg page after "No Snakes app? Get Snakes": the install steps over it, saying they save the egg',
    show: (g) => (
      g.title(null, 'ios-safari'),
      g.screens.showArrival(friends(1)[0], { tab: true, guide: 'ios-safari', page: true }),
      g.screens.charmLinkCopied(),
      g.screens.showInstall('ios-safari', { egg: true })
    ),
  },
  {
    name: 'charm-tab-android', round: 1, about: 'Chrome on Android opened from a Charm link (so Snakes most likely isn\'t installed): the egg page leads with adding Snakes, and says the egg is waiting in the app',
    show: (g) => (g.title(null, 'android'), g.screens.showArrival(friends(1)[0], { tab: true, guide: 'android', page: true })),
  },
  {
    name: 'charm-tab-elsewhere', round: 1, about: 'A tab that can\'t add Snakes (a laptop) opened from a Charm link: "Copy egg link" and Close',
    show: (g) => (g.title(), g.screens.showArrival(friends(2)[1], { tab: true, guide: null })),
  },
  {
    name: 'charm-tab-elsewhere-copied', round: 1, about: 'The laptop\'s card after "Copy egg link": in the button\'s place, where to open the link to add Snakes (no pictures: no Snakes app to open)',
    show: (g) => (g.title(), g.screens.showArrival(friends(2)[1], { tab: true, guide: null }), g.screens.charmLinkCopied()),
  },
  { name: 'charm-paste-box', round: 1, about: 'Paste couldn\'t read the clipboard: the box to paste a Charm link into', show: (g) => (appTitle(g, 5), g.screens.showPasteBox()) },
  { name: 'charm-bad-link', round: 1, about: 'A Charm link the game can\'t read: a short line that fades', show: (g) => (appTitle(g, 5), g.screens.charmNote('bad')) },
  { name: 'charm-newer-getting', round: 1, about: 'A Charm link for a newer Snakes: the line that stays while the game looks for a newer version', show: (g) => (appTitle(g, 5), g.screens.charmNote('getting', { stay: true })) },
  { name: 'charm-newer-none', round: 1, about: 'A Charm link for a newer Snakes, with none found: a short line, fading, that says to connect', show: (g) => (appTitle(g, 5), g.screens.charmNote('newer')) },
  { name: 'charm-no-link', round: 1, about: 'Paste found no Charm link: a short line, fading, that says what to do', show: (g) => (appTitle(g, 0), g.screens.charmNote('none')) },

  // ---- Round start (spec 8.5): waiting for the first touch
  {
    name: 'start-round-1', round: 1, about: 'Round start, first Round of a Game: the big number and the drawn hand',
    show: (g) => g.screens.showIntro(g.cur, { mouse: false }),
  },
  {
    name: 'start-round-1-mouse', round: 1, about: 'Round 1\'s start for a mouse or trackpad: an arrow pointer in place of the hand',
    show: (g) => g.screens.showIntro(g.cur, { mouse: true }),
  },
  {
    name: 'start-round-2', round: 2, about: 'Round start, Round 2: the Boost demo, a second hand holding while the first drags',
    show: (g) => g.screens.showIntro(g.cur, { mouse: false }),
  },
  {
    name: 'start-round-2-mouse', round: 2, about: 'Round 2\'s Boost demo for a mouse or trackpad: an arrow pointer drags, and the Space key is held down',
    show: (g) => g.screens.showIntro(g.cur, { mouse: true }),
  },
  {
    name: 'start-round-1-joystick', round: 1, about: 'Round 1\'s start with the joystick on: the hand pushes a joystick, away from the Snake',
    show: (g) => g.screens.showIntro(g.cur, { joystick: true }),
  },
  {
    name: 'start-round-2-joystick', round: 2, about: 'Round 2\'s Boost demo with the joystick on: the first hand pushes a joystick while the second holds',
    show: (g) => g.screens.showIntro(g.cur, { joystick: true }),
  },
  { name: 'start-round', round: 6, about: 'Round start, a regular Round', show: () => {} },
  { name: 'start-swarm', round: 4, about: 'Round start, a Swarm', show: () => {} },
  { name: 'start-feast', round: 8, about: 'Round start, a Feast', show: () => {} },
  { name: 'start-giant', round: 12, about: 'Round start, a Giant', show: () => {} },
  // Its Power-ups are left out: the screen is for the widths, and a Power-up near the edge would make every change to
  // how they look show up here.
  { name: 'start-round-123', round: 123, about: 'Round start with a three-digit Round number (badge and big number widths); on a phone held upright the strip takes its second line', show: (g) => placePowerUps(g, []) },

  // ---- playing (spec 8.4): a Simulated Player plays on, but the Round never ends
  { name: 'playing', round: 2, about: 'Playing an untimed Round', show: (g) => g.play(15) },
  { name: 'playing-timed', round: 9, about: 'Playing a timed Round: the clock in the strip', show: (g) => g.play(20) },
  { name: 'playing-hurry', round: 10, about: 'The last 10 seconds: the clock turns red and pulses', show: (g) => (g.play(20), g.holdClock(6)) },
  { name: 'playing-swarm', round: 4, about: 'Playing a Swarm: its floor, badge symbol, the Length grown and the clock', show: (g) => g.play(10) },
  { name: 'playing-giant', round: 12, about: 'Playing a Giant: the biggest Snakes', show: (g) => g.play(10) },

  {
    name: 'playing-short', round: 1, about: 'Short Snakes close up, Lengths 3 to 10 as Bites leave them, held still: the Slither where the neck and tail meet',
    show: (g) => (g.play(8), shortSnakes(g)),
  },
  { name: 'playing-crossing', round: 6, about: 'The Player\'s Snake crossing itself: the stretch nearer the head rises over the other in a bump', show: (g) => (g.play(4), crossingSelf(g)) },
  { name: 'playing-eating', round: 5, settle: 0.5, about: 'Food going into an open mouth, pulled in by Super Magnet: over the lower jaw, under the upper head', show: (g) => (g.play(6), eatingFood(g)) },
  // the hidden Tiger Skin on the Player's Snake, as ?skin=tiger puts it (spec 8.2, 14); Bots keep Plain
  { name: 'playing-tiger', round: 6, skin: 'tiger', about: 'The Tiger Skin on the Player\'s Snake (?skin=tiger), crossing itself; Bots keep Plain', show: (g) => (g.play(4), crossingSelf(g)) },
  { name: 'playing-tiger-eating', round: 5, skin: 'tiger', settle: 0.5, about: 'The Tiger Skin with its mouth open on Food: ears, cat eyes and nose, the pointier snout', show: (g) => (g.play(6), eatingFood(g)) },
  { name: 'playing-wolf-eating', round: 5, skin: 'wolf', settle: 0.5, about: 'The Wolf Skin with its mouth open on Food: pointed ears, almond eyes, the dog nose', show: (g) => (g.play(6), eatingFood(g)) },
  { name: 'playing-wolf', round: 6, skin: 'wolf', about: 'The Wolf Skin on the Player\'s Snake (?skin=wolf), crossing itself; Bots keep Plain', show: (g) => (g.play(4), crossingSelf(g)) },
  { name: 'playing-cute-eating', round: 5, skin: 'cute', settle: 0.5, about: 'The Cute Skin with its mouth open on Food: the heart on its forehead, heart ears at the back of the head, big pupils and glints', show: (g) => (g.play(6), eatingFood(g)) },
  { name: 'playing-cute', round: 6, skin: 'cute', about: 'The Cute Skin on the Player\'s Snake (?skin=cute), crossing itself: salmon and magenta hearts in ink outlines down the back, ending in its heart tail; Bots keep Plain', show: (g) => (g.play(4), crossingSelf(g)) },
  { name: 'playing-eagle-eating', round: 5, skin: 'eagle', settle: 0.5, about: 'The Eagle Skin (?skin=eagle) with its mouth open on Food: the yellow hooked beak and lower beak, the dark crest, deep gold cat eyes like Tiger\'s', show: (g) => (g.play(6), eatingFood(g)) },
  { name: 'playing-humm-eating', round: 5, skin: 'humm', settle: 0.5, about: 'The Hummingbird Skin (?skin=humm) with its mouth open on Food: the long needle, the plume crest, rounded eyes with dark pupils and a lilac glint', show: (g) => (g.play(6), eatingFood(g)) },
  { name: 'playing-mtn', round: 6, skin: 'mtn', about: 'The Mountain Kingsnake Skin on the Player\'s Snake (?skin=mtn), crossing itself: yellow rings, black bands and red patches, with scale lines fading out toward the spine; Bots keep Plain', show: (g) => (g.play(4), crossingSelf(g)) },
  { name: 'playing-mtn-eating', round: 5, skin: 'mtn', settle: 0.5, about: 'The Mountain Kingsnake Skin (?skin=mtn) with its mouth open on Food: a red band round the eyes, a black snout, yellow at the back of the head', show: (g) => (g.play(6), eatingFood(g)) },
  // Parts on the back, as ?back= puts them on the Player's Snake (spec 8.2, 14), until the Shark and Fire Skins wear them
  { name: 'playing-fin', round: 6, back: 'fin', about: 'Shark\'s fin standing on the Player\'s back (?back=fin), seen from the side; Bots keep Plain', show: (g) => (g.play(4), sideways(g)) },
  { name: 'playing-spikes', round: 6, back: 'spikes', about: 'Fire\'s spikes standing along the Player\'s back (?back=spikes), seen from the side; Bots keep Plain', show: (g) => (g.play(4), sideways(g)) },

  // ---- pause (spec 8.6)
  { name: 'paused', round: 6, about: 'Paused during play', show: (g) => (g.play(10), g.pause()) },
  { name: 'paused-exit', round: 6, about: 'Exit while paused: the "Exit this Game?" card', show: (g) => (g.play(10), g.pause(), g.screens.askExit()) },
  { name: 'paused-round-1', round: 1, about: 'Paused before the first touch in Round 1 (the drawn hand hides)', show: (g) => g.pause() },

  // ---- Round cleared (spec 8.7)
  { name: 'cleared', round: 3, settle: 5.5, about: 'Round cleared, fast: a speed bonus', show: (g) => scored(g, 'cleared', g.cur.target * 0.5) },
  { name: 'cleared-slow', round: 7, settle: 5.5, about: 'Round cleared after the Target Time: no speed bonus', show: (g) => scored(g, 'cleared', g.cur.target * 1.2) },

  {
    name: 'cleared-extra-life', round: 10, settle: 7, about: 'Round 10 cleared: it earns a Life, whose +1 flies into the strip',
    show: (g) => scored(g, 'cleared', g.cur.target * 0.8),
  },

  // ---- a Special Round's end (spec 8.8)
  { name: 'special-bell', round: 8, settle: 5.5, about: 'A Feast run to the bell: the Length grown × 3', show: (g) => scored(g, 'bell', g.cur.limit, 142) },
  { name: 'special-died', round: 4, settle: 5.5, about: 'A Swarm ended by dying: it keeps the Length grown, × 2', show: (g) => scored(g, 'died', 30, 47) },
  { name: 'special-bell-giant', round: 12, settle: 5.5, about: 'A Giant run to the bell: the Length grown × 4', show: (g) => scored(g, 'bell', g.cur.limit, 188) },

  {
    name: 'special-extra-life', round: 20, settle: 7, about: 'A Feast in Round 20, run to the bell: it earns a Life too',
    show: (g) => scored(g, 'bell', g.cur.limit, 210),
  },

  // ---- a regular Round failed with a Life in reserve: the "life lost" card (spec 8.9)
  { name: 'life-lost', round: 6, settle: 1.8, about: 'Dying with a Life left: the "life lost" card, the Lives drop from 2 to 1', show: (g) => lost(g, { progress: 0.7, lives: 2 }) },
  {
    name: 'life-lost-timeout', round: 9, settle: 1.8, about: 'Running out of time with a Life left: the card with the clock',
    show: (g) => lost(g, { progress: 0.9, lives: 2, timeout: true }),
  },
  { name: 'life-lost-last', round: 7, settle: 1.8, about: 'Spending the last Life: the Lives drop from 1 to 0, and the strip shows 0', show: (g) => lost(g, { progress: 0.35, lives: 1 }) },

  // ---- the end screen (spec 8.9)
  { name: 'end', round: 5, settle: 1.5, about: 'End screen, the first Game on this device (no Best yet)', show: (g) => end(g, { score: 434 }) },
  {
    name: 'end-timeout', round: 10, settle: 1.5, about: 'End screen after a time out, Best not beaten',
    show: (g) => end(g, { timeout: true, progress: 0.85, score: 1180, best: best(1462, 12) }),
  },
  {
    name: 'end-new-best', round: 7, settle: 2.5, about: 'End screen with a new Best (it flies into the crown); a newer version is ready',
    show: (g) => {
      end(g, { score: 791, oldBest: best(560, 5), best: best(791, 7), newBest: true });
      g.screens.setNextVersion(typeof g.version === 'number' ? g.version + 1 : 2);
    },
  },
  {
    name: 'end-big', round: 87, settle: 1.5, about: 'End screen with long numbers (widths)',
    show: (g) => end(g, { progress: 0.97, score: 12345, best: best(15678, 103) }),
  },

  // ---- Power-ups (spec 8.2): how Power-ups and their abilities look.
  {
    name: 'power-ups', round: 5,
    about: 'Power-ups in the Arena (the comet is Super Speed, the magnet Super Magnet), by Food and Remains',
    show: (g) => {
      placePowerUps(g, [[150, -110, 'speed'], [150, 110, 'magnet'], [330, 0, 'speed'], [-200, 170, 'magnet']]);
      const p = g.world.player;
      for (let k = 0; k < 5; k++) {
        const a = p.angle + 0.9;
        spawnFood(g.world, { x: p.x + Math.cos(a) * (230 + k * 14) + k * 6, y: p.y + Math.sin(a) * (230 + k * 14) - k * 9 }, 3, REMAINS);
      }
    },
  },
  {
    name: 'power-up-speed', round: 5, about: 'The Player with Super Speed: comet flames off the tail, fire along the body',
    show: (g) => (g.play(12), holdAbilities(g, (s) => s.isPlayer && { speed: true })),
  },
  {
    name: 'power-up-magnet', round: 5, about: "The Player with Super Magnet: the field fades out at the magnet's reach",
    show: (g) => (g.play(12), holdAbilities(g, (s) => s.isPlayer && { magnet: true })),
  },
  {
    name: 'power-up-both', round: 5, about: 'The Player with both abilities at once',
    show: (g) => (g.play(12), holdAbilities(g, (s) => s.isPlayer && { speed: true, magnet: true })),
  },
  {
    name: 'power-up-ending', round: 5,
    about: 'Abilities ending: each blinks faster and faster in its last 2 seconds, then stops (Super Speed first)',
    show: (g) => (g.play(12), loopEnding(g)),
  },
  {
    name: 'power-ups-bite-scales', round: 5,
    about: 'Fangs (the red mouth) and Scales (the teal shield) in the Arena: placeholders for play testing',
    show: (g) => placePowerUps(g, [[150, -110, 'fangs'], [150, 110, 'scales'], [330, 0, 'fangs'], [-200, 170, 'scales']]),
  },
  {
    name: 'power-up-fangs', round: 5, about: 'The Player with Fangs: a red glow throbs round the head (a placeholder)',
    show: (g) => (g.play(12), holdAbilities(g, (s) => s.isPlayer && { fangs: true })),
  },
  {
    name: 'power-up-scales', round: 5, about: 'The Player with Scales: scales shine along the body (a placeholder)',
    show: (g) => (g.play(12), holdAbilities(g, (s) => s.isPlayer && { scales: true })),
  },
  {
    name: 'power-up-bots', round: 6, about: 'Bots with abilities, and Power-ups around the Player',
    show: (g) => {
      g.play(10);
      placePowerUps(g, [[180, -140, 'speed'], [220, 160, 'magnet'], [-160, -200, 'fangs'], [-120, 220, 'scales']]);
      holdAbilities(g, (s) => !s.isPlayer && [{ speed: true }, { magnet: true }, { fangs: true }, { scales: true }, { speed: true, magnet: true }][s.id % 5]);
    },
  },
];

export const findScreen = (name) => SCREENS.find((s) => s.name === name) ?? null;

// The picker: ◀, the list of screens, ▶, in the bottom right corner. Each choice reloads the page.
export function mountPicker(current) {
  const i = SCREENS.indexOf(current);
  const go = (s) => {
    const p = new URLSearchParams(location.search);
    p.set('screen', s.name);
    location.search = p.toString();
  };
  const bar = document.createElement('div');
  bar.id = 'screenpick';
  bar.style.cssText =
    'position:fixed;z-index:20;right:calc(var(--sar) + 10px);bottom:calc(var(--sab) + 10px);display:flex;gap:6px;align-items:center;' +
    'padding:6px;border-radius:14px;background:rgba(0,0,0,0.7);font:600 15px system-ui,sans-serif;touch-action:manipulation;';
  const btn = (label, to) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = 'width:44px;height:44px;border:0;border-radius:10px;background:#2a3442;color:#fff;font-size:20px;';
    b.addEventListener('click', () => go(SCREENS[(to + SCREENS.length) % SCREENS.length]));
    return b;
  };
  const list = document.createElement('select');
  list.style.cssText = 'height:44px;max-width:52vw;border:0;border-radius:10px;background:#2a3442;color:#fff;font:inherit;padding:0 8px;';
  SCREENS.forEach((s, k) => list.add(new Option(`${k + 1}/${SCREENS.length}  ${s.name}`, s.name, false, k === i)));
  list.title = current.about;
  list.addEventListener('change', () => go(findScreen(list.value)));
  bar.append(btn('◀', i - 1), list, btn('▶', i + 1));
  // Keep the page's own touch handling (no scrolling or zooming) from swallowing taps on the picker.
  for (const ev of ['pointerdown', 'touchstart']) bar.addEventListener(ev, (e) => e.stopPropagation());
  // A screen with a card open (a modal dialog) leaves the rest of the page inert and under it, so there the picker goes
  // inside the card's dialog: the last one opened, when one opens over another.
  const open = [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal'));
  const top = open.find((d) => d.id === 'install') ?? open.at(-1);
  (top ?? document.body).appendChild(bar);
}
