// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Game page check (not a unit test): builds the game page (version 'dev', no service worker), and a Preview Build
// of it under preview/, serves them and drives Chromium (Playwright, a dev dependency; `npx playwright install chromium` once) through what only
// the page itself decides: pausing and resuming with touches and buttons (spec 4.2 and 8.6), how a Special Round
// ends (spec 6.5), when a Best Score is saved (spec 7 and 14), and Diagnostics mode: turning it on and off, and where
// and when it shows the frame rate and the start-up times (spec 14).
//   node scripts/game-check.mjs
// The mouse stands in for one finger (Input reads pointer events, whatever made them); two fingers at once
// are touches sent through Chromium's DevTools protocol. Math.random is seeded, so every run plays the same
// Arena. Temporary files go under $TMPDIR.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { build } from 'esbuild';
import { turnRateFor } from '../src/logic/rules.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;

// ---- build the game page and serve it
const site = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'snakes-game-check-'));
await build({
  entryPoints: [join(root, 'src/app/main.js')],
  bundle: true,
  format: 'esm',
  target: 'safari16',
  outfile: join(site, 'main.js'),
  define: { __VERSION__: JSON.stringify('dev') },
  logLevel: 'warning',
});
copyFileSync(join(root, 'src/index.html'), join(site, 'index.html'));
// A Preview Build of pull request 7 (spec 14), as scripts/build.mjs --preview makes it.
mkdirSync(join(site, 'preview'));
await build({
  entryPoints: [join(root, 'src/app/main.js')],
  bundle: true,
  format: 'esm',
  target: 'safari16',
  outfile: join(site, 'preview/main.js'),
  define: { __VERSION__: JSON.stringify('dev'), __PREVIEW__: '7' },
  logLevel: 'warning',
});
copyFileSync(join(root, 'src/index.html'), join(site, 'preview/index.html'));
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = createServer((req, res) => {
  const file = join(site, new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  try {
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, 'localhost', r));
const origin = `http://localhost:${server.address().port}`;

// ---- the checks
let failed = false;
const ok = (cond, what) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
  if (!cond) failed = true;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 1180;
const H = 820; // an iPad Air in landscape
const browser = await chromium.launch();
const errors = [];

// A fresh page on the game, waiting for the first touch.
async function fresh(search = '', opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, ...opts });
  await ctx.addInitScript(() => {
    let a = 12345;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(origin + '/' + search);
  await waitFor(page, () => window.__game?.state === 'waiting');
  return { ctx, page };
}
// Polls fn in the page until it's truthy, for up to `secs` seconds, and says whether it became truthy.
async function until(page, fn, arg, secs = 10) {
  for (const end = Date.now() + secs * 1000; Date.now() < end; await sleep(50)) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
  }
  return false;
}
// The same, but a time-out ends the check.
async function waitFor(page, fn, arg, secs = 10) {
  if (!(await until(page, fn, arg, secs))) throw new Error('timed out waiting for: ' + String(fn).slice(0, 100));
}
const state = (page) => page.evaluate(() => window.__game.state);
const heading = (page) => page.evaluate(() => Math.cos(window.__game.world.player.angle)); // +1 right, −1 left
// Game time for the Player's Snake to turn half round at its turn rate (spec 4.2).
const halfTurn = async (page) => Math.PI / turnRateFor(await page.evaluate(() => window.__game.world.player.L));
// Lets `secs` of game time pass (not wall time, which on a slow runner covers much less of it).
async function gameTime(page, secs) {
  const t0 = await page.evaluate(() => window.__game.world.t);
  await waitFor(page, (t) => window.__game.world.t >= t, t0 + secs, 60);
}
// Whether the Snake comes to head left (side −1) or right (+1), within 25°, in the game time a half turn takes plus
// half a second. The bound is game time: on a slow runner, drawing a few frames a second, it takes many seconds of
// wall time, and a longer wait would let the soft wall turn a Snake that isn't steering.
async function turnsTo(page, side) {
  const t0 = await page.evaluate(() => window.__game.world.t);
  const arg = { side, end: t0 + (await halfTurn(page)) + 0.5 };
  await waitFor(page, (a) => Math.cos(window.__game.world.player.angle) * a.side > 0.9 || window.__game.world.t >= a.end, arg, 60);
  return (await heading(page)) * side > 0.9;
}
const playing = () => window.__game.state === 'playing';
// Places on the Arena well clear of the strip, the ⏸ button and the pause screen's buttons.
const RIGHT = [W - 60, H * 0.75];
const LEFT = [60, H * 0.75];
// Taps ⏸ and waits for the pause. The mouse is left over the button, so move it before pressing on the Arena.
async function pauseButton(page) {
  await page.click('#pausebtn');
  await waitFor(page, () => window.__game.state === 'paused');
}
const keepPlaying = (page) => page.click('.resume');

// Plays a Game opened with `search` through one cleared Round and a death in the next, and reads the stored
// Best Score after each. The Round after the clear must be a regular one, so the death ends the Game.
async function bestScore(search) {
  const { ctx, page } = await fresh(search);
  const sim = search.includes('sim=');
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('snakes.bestScore')));
  const play = async () => {
    if (!sim) {
      await page.mouse.move(...RIGHT);
      await page.mouse.down();
      await page.mouse.up();
    }
    await waitFor(page, () => window.__game.state === 'playing');
  };
  await play();
  await endRound(page, 'clear');
  await waitFor(page, () => window.__game.state === 'frozen');
  const cleared = await page.evaluate(() => window.__game.game.score);
  const afterClear = await read();
  await nextRoundWaits(page);
  await play();
  await endRound(page, 'die');
  await waitFor(page, () => window.__game.state === 'over');
  const final = await page.evaluate(() => window.__game.game.score);
  const afterEnd = await read();
  await ctx.close();
  return { cleared, afterClear, final, afterEnd };
}

// Starts the waiting Round with a touch (or, with ?sim=, lets the Simulated Player start it).
async function startRound(page, sim = false) {
  if (!sim) {
    await page.mouse.move(...RIGHT);
    await page.mouse.down();
    await page.mouse.up();
  }
  await waitFor(page, () => window.__game.state === 'playing');
}

// Ends the playing Round by reaching into the page: 'clear' sets the Length to the Goal Length, 'die' marks the
// Snake dead, and 'bell' moves the start of the clock back by the time limit. grow: Lengths added first.
async function endRound(page, how, grow = 0) {
  await page.evaluate(
    ([how, grow]) => {
      const { world: w, cur } = window.__game;
      w.player.L += grow;
      if (how === 'clear') w.player.L = w.round.goalLength;
      else if (how === 'die') w.player.alive = false;
      else w.startT -= cur.limit;
    },
    [how, grow],
  );
}

// The card after a Round that scores, and the fade after it (about 6 seconds), run on the game's clock, which a
// frame advances by at most MAX_FRAME: on a slow runner, drawing a few frames a second, they take several times
// as long.
const nextRoundWaits = (page) => waitFor(page, () => window.__game.state === 'waiting', undefined, 60);

try {
  // 1. The first touch starts the Round and steers. Paused while playing, a new touch on the Arena resumes, and
  //    dragging it steers at once. Every Round starts with the Snake heading right (spec 4.8), so steering is
  //    checked by turning it round.
  {
    const { ctx, page } = await fresh();
    await page.mouse.move(...LEFT);
    await page.mouse.down();
    ok(await until(page, playing), 'the first touch starts the Round');
    ok(await turnsTo(page, -1), 'the first touch steers: the Snake turns toward it');
    await page.mouse.up();
    await pauseButton(page);
    ok((await state(page)) === 'paused', '⏸ pauses a playing Round');
    await page.mouse.move(...LEFT); // off the ⏸ button
    await page.mouse.down(); // a new touch on the Arena
    ok((await state(page)) === 'playing', 'a new touch on the Arena resumes the Round');
    await page.mouse.move(...RIGHT, { steps: 5 }); // the same finger, dragged without lifting
    ok(await turnsTo(page, 1), 'the touch that resumed steers: the Snake follows the drag');
    await page.mouse.up();
    await ctx.close();
  }

  // 2. A finger on the glass when the pause began stays forgotten, even held through ▶, which resumes a
  //    playing Round. Two fingers at once need real touches (Chromium's DevTools protocol).
  {
    const { ctx, page } = await fresh('', { hasTouch: true });
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [LEFT]);
    ok(await until(page, playing), 'a touch starts the Round');
    ok(await turnsTo(page, -1), 'the touch steers: the Snake turns toward it');
    await page.setViewportSize({ width: H, height: W }); // turning the iPad pauses
    await waitFor(page, () => window.__game.state === 'paused');
    await page.setViewportSize({ width: W, height: H });
    await touch('touchMove', [RIGHT]); // the same finger, still down, moves
    await sleep(300);
    ok((await state(page)) === 'paused', 'a finger already on the glass when the pause began does not resume');
    const b = await page.locator('.resume').boundingBox();
    await touch('touchStart', [RIGHT, [b.x + b.width / 2, b.y + b.height / 2]]); // a second finger taps ▶
    ok((await state(page)) === 'playing', '▶ resumes a playing Round');
    await gameTime(page, (await halfTurn(page)) + 0.5); // both fingers stay down, long enough for a turn to show
    ok((await heading(page)) < -0.9, 'the finger held since before the pause still does not steer');
    await touch('touchEnd', []);
    await ctx.close();
  }

  // 3. Paused before the first touch, a touch on the Arena goes back to waiting; only a later touch starts.
  {
    const { ctx, page } = await fresh();
    await pauseButton(page);
    ok((await state(page)) === 'paused', '⏸ pauses a Round waiting for its first touch');
    await page.mouse.move(...RIGHT);
    await page.mouse.down();
    ok((await state(page)) === 'waiting', 'a touch on the Arena goes back to waiting, not playing');
    await page.mouse.move(...LEFT, { steps: 5 });
    await sleep(500);
    ok((await state(page)) === 'waiting', 'holding and dragging that touch does not start the Round');
    await page.mouse.up();
    await page.mouse.down();
    ok((await state(page)) === 'playing', 'the next new touch starts the Round');
    await page.mouse.up();
    await ctx.close();
  }

  // 4. The same with ▶.
  {
    const { ctx, page } = await fresh();
    await pauseButton(page);
    await keepPlaying(page);
    ok((await state(page)) === 'waiting', '▶ goes back to waiting');
    await sleep(500);
    ok((await state(page)) === 'waiting', 'and the Round still waits');
    await page.mouse.move(...RIGHT);
    await page.mouse.down();
    ok((await state(page)) === 'playing', 'a new touch then starts the Round');
    await page.mouse.up();
    await ctx.close();
  }

  // 5. Best Score (spec 7 and 14): an ordinary Game saves it at a clear and at its end; a Game started with a
  //    testing aid never does, ?round=1 included, and no Game in a Preview Build does. To be quick, the check reaches into the page: it sets the
  //    Snake's Length to the Goal Length to clear a Round, and marks the Snake dead to end the Game.
  {
    const ordinary = await bestScore('');
    const saved = ordinary.afterClear;
    ok(saved?.score === ordinary.cleared && saved?.round === 2, 'an ordinary Game saves its Best Score at a clear');
    ok(ordinary.afterEnd?.score === ordinary.final && ordinary.final > 0, 'and it stands at the Game end');
    for (const search of ['?round=1', '?round=2', '?sim=good', '?sim=expert', 'preview/']) {
      const aid = await bestScore(search);
      ok(aid.cleared > 0 && aid.afterClear === null, `${search}: no Best Score saved at a clear`);
      ok(aid.afterEnd === null, `${search}: none saved at the Game end either`);
    }
  }

  // 6. A Special Round (spec 6.2, 6.5, 7): it ends at its bell or at a death, scores the Length grown either way,
  //    saves a new Best Score as a clear does, and the Game goes on. An ordinary Game is played to the first
  //    Special Round by clearing the Rounds before it.
  {
    const { ctx, page } = await fresh();
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('snakes.bestScore')));
    let n = 1;
    while (!(await page.evaluate(() => window.__game.cur.special))) {
      await startRound(page);
      await endRound(page, 'clear');
      await nextRoundWaits(page);
      n++;
    }
    const before = await page.evaluate(() => window.__game.game.score);
    await startRound(page);
    await endRound(page, 'die', 20);
    await waitFor(page, () => window.__game.state === 'frozen');
    const died = await page.evaluate(() => window.__game.game.score);
    ok(died > before, `dying in Special Round ${n} keeps the Length grown: the Score goes from ${before} to ${died}`);
    const best = await read();
    ok(best?.score === died && best?.round === n + 1, `and saves the new Best Score with the next Round (${JSON.stringify(best)})`);
    await nextRoundWaits(page);
    ok(await page.evaluate((m) => window.__game.cur.n === m && !window.__game.game.over, n + 1), 'and the Game goes on to the next Round');
    await ctx.close();
  }
  {
    // ?round=8 starts at a Special Round (a Feast).
    const { ctx, page } = await fresh('?round=8');
    await startRound(page);
    await page.evaluate(() => {
      window.__game.world.player.L += 500;
    });
    await sleep(300);
    ok((await state(page)) === 'playing', 'a Special Round plays on however long the Snake grows: it has no Goal to clear');
    await endRound(page, 'bell');
    await waitFor(page, () => window.__game.state === 'frozen');
    ok((await page.evaluate(() => window.__game.game.score)) > 0, 'a Special Round ends at its bell and scores the Length grown');
    await nextRoundWaits(page);
    ok(await page.evaluate(() => window.__game.cur.n === 9), 'and the Game goes on to the next Round');
    await ctx.close();
  }

  // 7. A Preview Build names its pull request in the version corner (spec 14), shown at the start of a Game.
  {
    const { ctx, page } = await fresh('preview/');
    const corner = await page.evaluate(() => {
      const el = document.getElementById('version');
      return el.hidden ? null : el.textContent;
    });
    ok(corner === 'PR 7 vdev', `a Preview Build names its pull request in the version corner (${corner})`);
    await ctx.close();
  }

  // 8. Diagnostics mode (spec 14): a triple tap on the Round badge shows the frame rate, and the device keeps it on
  //    until another triple tap. The taps also reach the Arena: the first starts the waiting Round.
  {
    const { ctx, page } = await fresh();
    const shown = () => page.evaluate(() => !document.getElementById('diag').hidden);
    const tapThrice = async ([x, y]) => {
      for (let i = 0; i < 3; i++) await page.mouse.click(x, y);
    };
    const b = await page.locator('#badge').boundingBox();
    const BADGE = [b.x + b.width / 2, b.y + b.height / 2];
    const reload = async () => {
      await page.reload();
      await waitFor(page, () => window.__game?.state === 'waiting');
    };
    ok(!(await shown()), 'Diagnostics mode starts off');
    await tapThrice(LEFT);
    ok(!(await shown()), 'three taps on the Arena do not turn it on');
    await reload();
    await tapThrice(BADGE);
    ok(await shown(), 'a triple tap on the Round badge turns it on');
    ok((await state(page)) === 'playing', 'and the taps reach the Arena: the first starts the waiting Round');
    const fps = /^\d+ fps now · \d+ lowest this Round$/;
    ok(
      await until(page, (re) => new RegExp(re).test(document.getElementById('diag').textContent), fps.source),
      `it shows the frame rate and the lowest second (${await page.evaluate(() => document.getElementById('diag').textContent)})`,
    );
    await reload();
    ok(await shown(), 'it stays on when the game opens again');
    await tapThrice(BADGE);
    ok(!(await shown()), 'another triple tap turns it off');
    await reload();
    ok(!(await shown()), 'and it stays off');
    await ctx.close();
  }

  // 9. Diagnostics mode (spec 14, issue 108): the frame rate in the left third of the screen, and while the game is
  //    still (waiting for the first touch, or paused) this launch's start-up times in the right third, counted from
  //    the page opening here since no launcher opened it. While playing, only the frame rate shows.
  {
    const { ctx, page } = await fresh();
    await page.evaluate(() => localStorage.setItem('snakes.diagnostics', '1')); // as a triple tap leaves it
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'waiting');
    const box = (id) => page.evaluate((id) => {
      const el = document.getElementById(id);
      if (el.hidden) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, text: el.textContent };
    }, id);
    await waitFor(page, () => document.getElementById('diag-startup').textContent.includes('first frame drawn'));
    const live = await box('diag');
    const fixed = await box('diag-startup');
    ok(live && live.right <= W / 3, `waiting: the frame rate is in the left third (${live?.left}–${live?.right})`);
    ok(fixed && fixed.left >= (W * 2) / 3, `and the start-up times in the right third (${fixed?.left}–${fixed?.right})`);
    const lines = fixed?.text.split('\n') ?? [];
    const at = (what) => lines.findIndex((l) => l.endsWith(what));
    const times = lines.filter((l) => /^\s*\d+ {2}/.test(l)).map((l) => Number(l.trim().split(/\s+/)[0]));
    ok(lines[0] === 'Start-up, this launch' && /^\d+ ms to the first frame$/.test(lines[2]) && lines.includes('(no launcher: from the page opening)') &&
      at('opened') > 0 && at('main.js runs') > at('opened') && at('PixiJS ready') > at('main.js runs') && at('first frame drawn') > at('PixiJS ready'),
      `they list the page's steps in order, in whole milliseconds (${times.length} steps)`);
    ok(times.length > 0 && times.every((t, i) => Number.isInteger(t) && t >= 0 && (i === 0 || t >= times[i - 1])), 'never going back');
    await page.mouse.move(...RIGHT);
    await page.mouse.down();
    await page.mouse.up();
    await waitFor(page, playing);
    // The page decides at its next frame.
    ok((await until(page, () => document.getElementById('diag-startup').hidden)) && (await box('diag')) !== null, 'playing: only the frame rate shows');
    await pauseButton(page);
    ok(await until(page, () => !document.getElementById('diag-startup').hidden), 'paused: the start-up times show again');
    await ctx.close();
  }

  // 10. The end of a Round ends every ability (spec 4.10): a clear, and a death that ends the Game, with every
  //     Snake given both abilities just before.
  {
    const giveAll = (page) =>
      page.evaluate(() => {
        for (const s of window.__game.world.snakes) s.abilities = { speed: 30, magnet: 30 };
      });
    const anyLeft = (page) =>
      page.evaluate(() => window.__game.world.snakes.filter((s) => s.abilities.speed > 0 || s.abilities.magnet > 0).length);
    const { ctx, page } = await fresh();
    await startRound(page);
    await giveAll(page);
    await endRound(page, 'clear');
    await waitFor(page, () => window.__game.state === 'frozen');
    ok((await anyLeft(page)) === 0, 'a cleared Round ends every ability, under its card');
    await nextRoundWaits(page);
    await startRound(page);
    await giveAll(page);
    await endRound(page, 'die');
    await waitFor(page, () => window.__game.state === 'over');
    ok((await anyLeft(page)) === 0, 'a failed Round ends every ability, behind the end screen');
    await ctx.close();
  }

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (err) {
  console.log('FAIL', err.message);
  failed = true;
}
await browser.close();
server.close();
console.log(failed ? 'Game check FAILED' : 'Game check passed');
process.exit(failed ? 1 : 0);
