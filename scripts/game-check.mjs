// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Game page check (not a unit test): builds the game page (version 'dev', no service worker), and a Preview Build
// of it under preview/, serves them and drives Chromium (Playwright, a dev dependency; `npx playwright install chromium` once) through what only
// the page itself decides: the title screen and where the Game leads back to it (spec 8.10), pausing and resuming with
// touches and buttons (spec 4.2 and 8.6), how a Special Round ends (spec 6.5), when a Best Score is saved (spec 7 and
// 14), which drawn hands a Round start shows (spec 8.5), Diagnostics mode: turning it on and off, and where and when
// it shows the frame rate and the start-up times (spec 14), Counts: which are sent to GoatCounter, where, when, and
// with what (spec 16), the slot's install steps in a browser tab (spec 8.10), Lives: a failure with a Life left
// plays the Round again, saving nothing (spec 6.5, 7, 8.9), receiving Charms (spec 8.11), and
// the settings card (spec 8.12).
//   node scripts/game-check.mjs
//   GAME_CHECK_JOBS=<n>   how many blocks of checks run at once (default 1)
//   GAME_CHECK_TIMES=1    also print how long each block took, on stderr
//   GAME_CHECK_SHARD=k/n  run only the kth of every n blocks (CI runs the check on 3 runners at once)
// The mouse stands in for one finger (Input reads pointer events, whatever made them); two fingers at once
// are touches sent through Chromium's DevTools protocol. Math.random is seeded, so every run plays the same
// Arena. Temporary files go under $TMPDIR.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { build } from 'esbuild';
import { turnRateFor } from '../src/logic/rules.js';
import { charmLink, CHARM_SHELF_MAX, CHARM_UNLOCK_BEST, pickedColor } from '../src/logic/charms.js';
import { LIVES_START, LIFE_EVERY } from '../src/logic/game.js';
import { CHANGES } from '../src/app/changes.js';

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
  loader: { '.png': 'dataurl' }, // the Skins' pictures (spec 8.2), folded into main.js
  logLevel: 'warning',
});
copyFileSync(join(root, 'src/index.html'), join(site, 'index.html'));
// The same page in a version folder, as published (spec 10): its first script sets the address back to the launcher's
// and, in a browser that installs from one (Chromium), links the manifest.
mkdirSync(join(site, 'v1'));
for (const f of ['index.html', 'main.js']) copyFileSync(join(site, f), join(site, 'v1', f));
// A Preview Build of pull request 7 (spec 14), as scripts/build.mjs --preview makes it.
mkdirSync(join(site, 'preview'));
await build({
  entryPoints: [join(root, 'src/app/main.js')],
  bundle: true,
  format: 'esm',
  target: 'safari16',
  outfile: join(site, 'preview/main.js'),
  define: { __VERSION__: JSON.stringify('dev'), __PREVIEW__: '7' },
  loader: { '.png': 'dataurl' }, // the Skins' pictures (spec 8.2), folded into main.js
  logLevel: 'warning',
});
copyFileSync(join(root, 'src/index.html'), join(site, 'preview/index.html'));
// The Charm page, as published beside the launcher (spec 8.11); here it forwards straight to the game page.
mkdirSync(join(site, 'charm/egg'), { recursive: true });
copyFileSync(join(root, 'src/launcher/charm/egg/index.html'), join(site, 'charm/egg/index.html'));
// The game's typeface beside each copy of the page, at the path the page asks for (issue 311).
for (const dir of ['', 'v1', 'preview']) {
  mkdirSync(join(site, dir, 'vendor/nunito'), { recursive: true });
  copyFileSync(join(root, 'src/vendor/nunito/nunito.woff2'), join(site, dir, 'vendor/nunito/nunito.woff2'));
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const file = join(site, new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  let body;
  try {
    body = readFileSync(file);
  } catch {
    return res.writeHead(404).end();
  }
  res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body);
});
await new Promise((r) => server.listen(0, 'localhost', r));
const origin = `http://localhost:${server.address().port}`;

// ---- the checks
// Each block of checks below is a job, and up to JOBS of them run at once, each in its own browser contexts: most of
// a block's time is spent waiting on the game's own clocks (a Round's clear, the score card counting up), so running
// them side by side shortens the check without making any one of them faster. Each job's lines are held and printed
// together, in the order the blocks are written. By default one at a time; GAME_CHECK_JOBS=4 runs 4 at once, each
// with its own browser, which on a fast 4-processor machine takes the check from 8.6 to 2.6 min. (Each page draws in
// software, and a GitHub runner gains nothing from that: 4 or 3 at once timed out, and 2 took longer than 1. CI splits
// the jobs across runners instead, with GAME_CHECK_SHARD.)
const JOBS = Math.max(1, Number(process.env.GAME_CHECK_JOBS) || 1);
// GAME_CHECK_SHARD=k/n: run only every nth job, starting with the kth, so n runners can share the check.
const [SHARD, SHARDS] = (process.env.GAME_CHECK_SHARD || '1/1').split('/').map(Number);
let failed = false;
const jobLog = new AsyncLocalStorage(); // the running job's { lines, browser }
const ok = (cond, what) => {
  const line = `${cond ? 'ok  ' : 'FAIL'} ${what}`;
  const lines = jobLog.getStore()?.lines;
  if (lines) lines.push(line);
  else console.log(line);
  if (!cond) failed = true;
};
const jobs = [];
let jobCount = 0;
const job = (fn) => {
  if (jobCount++ % SHARDS === SHARD - 1) jobs.push(fn);
};
// Runs every job, JOBS at a time, and prints each one's lines once it and every job before it have finished. A job
// that throws fails, and the others go on.
async function runJobs() {
  const logs = jobs.map(() => []);
  const done = jobs.map(() => null);
  let next = 0;
  let printed = 0;
  const flush = () => {
    while (printed < jobs.length && done[printed]) for (const line of logs[printed++]) console.log(line);
  };
  const worker = async () => {
    const browser = await chromium.launch();
    browsers.push(browser);
    while (next < jobs.length) {
      const i = next++;
      const t0 = Date.now();
      const contexts = [];
      await jobLog.run({ lines: logs[i], browser, contexts }, async () => {
        try {
          await jobs[i]();
        } catch (err) {
          ok(false, `the checks stopped: ${err.message}`);
        }
      });
      await Promise.all(contexts.map((c) => c.close().catch(() => {})));
      done[i] = true;
      if (process.env.GAME_CHECK_TIMES) console.error(`job ${i + 1}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${logs[i][0] ?? ''}`);
      flush();
    }
  };
  await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, worker));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 1180;
const H = 820; // an iPad Air in landscape
// Each worker running jobs has a browser of its own: one browser draws every page in one process, which would be the
// bottleneck. Outside a job, the first one.
const browsers = [];
const browserNow = () => jobLog.getStore()?.browser ?? browsers[0];
// A browser context for the running job, closed when the job ends if the job didn't close it (as when a check throws),
// so a page left running doesn't slow the jobs after it.
async function newContext(opts) {
  const ctx = await browserNow().newContext(opts);
  jobLog.getStore()?.contexts.push(ctx);
  return ctx;
}
const errors = [];
// Requests to GoatCounter from pages served here, on localhost: there must be none (spec 16).
const stray = [];

// A fresh page on the game, waiting for the first touch: Play pressed on the title screen, unless a testing aid skips
// it. opts.title: stay on the title screen. opts.app: as the Home Screen app. opts.setup: a script run in the page
// before the game's own. Any other opts go to the browser context.
async function fresh(search = '', { title = false, app = false, setup = null, ...opts } = {}) {
  const ctx = await newContext({ viewport: { width: W, height: H }, ...opts });
  await ctx.route(/goatcounter\.com/, (route) => {
    stray.push(route.request().url());
    return route.fulfill({ status: 204 });
  });
  if (app) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  if (setup) await ctx.addInitScript(setup);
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
  await waitFor(page, () => ['title', 'waiting'].includes(window.__game?.state));
  if (!title) await pressPlay(page);
  return { ctx, page };
}
// Presses Play if the title screen shows, and waits for the Round to wait for its first touch.
async function pressPlay(page) {
  if ((await state(page)) === 'title') await page.click('.t-play button');
  await waitFor(page, () => window.__game.state === 'waiting');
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
const keepPlaying = (page) => page.click('#center .resume');
// While paused: Exit, then Exit on the card that asks. The card takes taps once it has been up for a moment.
const askExit = (page) => page.click('#center .exit');
async function exitGame(page) {
  await askExit(page);
  await page.click('#exit.ready .exit');
}

// Plays a Game opened with `search` through one cleared Round and a death in the next, with no Life left, and reads
// the stored Best Score after each. The Round after the clear must be a regular one, so the death ends the Game.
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
  await lastLife(page);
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

// Spends every Life the Game has, by reaching into the page, so the next failure ends the Game (spec 6.5).
const lastLife = (page) => page.evaluate(() => (window.__game.game.lives = 0));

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

// A page at the published game's address, https://djspoons.github.io/snakes/game/ (or a Preview Build's,
// .../snakes/preview/), served from the files built above: only there are Counts sent (spec 16). Every request to
// GoatCounter is answered, and recorded in `sent` as its site ('snakes' or 'snakes-preview') and its query
// parameters: p is the Count's name. opts as for fresh(), but it stays on the title screen unless opts.play.
async function onPages(path = 'game/', { app = false, setup = null, play = false, ...opts } = {}) {
  const ctx = await newContext({ viewport: { width: W, height: H }, ...opts });
  if (app) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  if (setup) await ctx.addInitScript(setup);
  await ctx.route(/^https:\/\/djspoons\.github\.io\/snakes\//, (route) => {
    const rel = new URL(route.request().url()).pathname.replace(/^\/snakes\/game\//, '/').replace(/^\/snakes\/preview\//, '/preview/');
    const file = join(site, rel.replace(/\/$/, '/index.html'));
    try {
      return route.fulfill({ status: 200, contentType: types[extname(file)] || 'application/octet-stream', body: readFileSync(file) });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
  const sent = [];
  await ctx.route(/goatcounter\.com/, (route) => {
    const u = new URL(route.request().url());
    sent.push({ site: u.hostname.replace('.goatcounter.com', ''), ...Object.fromEntries(u.searchParams) });
    return route.fulfill({ status: 200, contentType: 'image/gif', body: '' });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://djspoons.github.io/snakes/' + path);
  await waitFor(page, () => ['title', 'waiting'].includes(window.__game?.state));
  if (play) await pressPlay(page);
  return { ctx, page, sent, names: () => sent.map((c) => c.p) };
}
// Waits up to 10 seconds of wall time for a Count named `name` to have been sent, and says whether it was.
async function arrives(sent, name) {
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(50)) if (sent.some((c) => c.p === name)) return true;
  return false;
}
// Gives a Count that must not be sent a second to go anyway.
const settle = () => sleep(1000);

try {
  // 1. The first touch starts the Round and steers. Paused while playing, a new touch on the Arena resumes, and
  //    dragging it steers at once. Every Round starts with the Snake heading right (spec 4.8), so steering is
  //    checked by turning it round.
  job(async () => {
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
  });

  // 2. A finger on the glass when the pause began stays forgotten, even held through ▶, which resumes a
  //    playing Round. Two fingers at once need real touches (Chromium's DevTools protocol).
  job(async () => {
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
    const b = await page.locator('#center .resume').boundingBox();
    await touch('touchStart', [RIGHT, [b.x + b.width / 2, b.y + b.height / 2]]); // a second finger taps ▶
    ok((await state(page)) === 'playing', '▶ resumes a playing Round');
    await gameTime(page, (await halfTurn(page)) + 0.5); // both fingers stay down, long enough for a turn to show
    ok((await heading(page)) < -0.9, 'the finger held since before the pause still does not steer');
    await touch('touchEnd', []);
    await ctx.close();
  });

  // 3. Paused before the first touch, a touch on the Arena goes back to waiting; only a later touch starts.
  job(async () => {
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
  });

  // 4. The same with ▶.
  job(async () => {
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
  });

  // 5. Best Score (spec 7 and 14): an ordinary Game saves it at a clear and at its end; a Game started with a
  //    testing aid never does, ?round=1 included, and no Game in a Preview Build does. To be quick, the check reaches into the page: it sets the
  //    Snake's Length to the Goal Length to clear a Round, and marks the Snake dead to end the Game.
  //    Each Game is a job of its own, since each takes a while.
  job(async () => {
    const ordinary = await bestScore('');
    const saved = ordinary.afterClear;
    ok(saved?.score === ordinary.cleared && saved?.round === 2, 'an ordinary Game saves its Best Score at a clear');
    ok(ordinary.afterEnd?.score === ordinary.final && ordinary.final > 0, 'and it stands at the Game end');
  });
  // ?skin= and ?back= change only how the Player's Snake is drawn (spec 14), so its Game saves as usual
  for (const search of ['?skin=tiger', '?skin=wolf', '?skin=cute', '?skin=eagle', '?skin=humm', '?skin=mtn', '?skin=garter', '?skin=cute&skinall=1', '?back=fin', '?back=spikes', '?back=spikes&skinall=1', '?back=constructor']) {
    job(async () => {
      const it = await bestScore(search);
      ok(it.afterClear?.score === it.cleared && it.afterEnd?.score === it.final && it.final > 0, `${search}: the Game saves its Best Score as usual`);
    });
  }
  for (const search of ['?round=1', '?round=2', '?sim=good', '?sim=expert', 'preview/']) {
    job(async () => {
      const aid = await bestScore(search);
      ok(aid.cleared > 0 && aid.afterClear === null, `${search}: no Best Score saved at a clear`);
      ok(aid.afterEnd === null, `${search}: none saved at the Game end either`);
    });
  }

  // 6. A Special Round (spec 6.2, 6.5, 7): it ends at its bell or at a death, scores the Length grown either way,
  //    saves a new Best Score as a clear does, and the Game goes on. An ordinary Game is played to the first
  //    Special Round by clearing the Rounds before it.
  job(async () => {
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
  });
  job(async () => {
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
  });

  // 7. A Preview Build names its pull request in the version corner (spec 14), shown at the start of a Game.
  job(async () => {
    const { ctx, page } = await fresh('preview/');
    const corner = await page.evaluate(() => {
      const el = document.getElementById('version');
      return el.hidden ? null : el.textContent;
    });
    ok(corner === 'PR 7 vdev', `a Preview Build names its pull request in the version corner (${corner})`);
    await ctx.close();
  });

  // 8. Diagnostics mode (spec 14): a triple tap on the Round badge shows the frame rate, and the device keeps it on
  //    until another triple tap. The taps also reach the Arena: the first starts the waiting Round.
  job(async () => {
    const { ctx, page } = await fresh();
    const shown = () => page.evaluate(() => !document.getElementById('diag').hidden);
    const tapThrice = async ([x, y]) => {
      for (let i = 0; i < 3; i++) await page.mouse.click(x, y);
    };
    const b = await page.locator('#badge').boundingBox();
    const BADGE = [b.x + b.width / 2, b.y + b.height / 2];
    const reload = async () => {
      await page.reload();
      await waitFor(page, () => window.__game?.state === 'title');
      await pressPlay(page);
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
      await until(page, (re) => new RegExp(re).test(document.getElementById('diag').textContent.split('\n')[0]), fps.source),
      `it shows the frame rate and the lowest second (${await page.evaluate(() => document.getElementById('diag').textContent.split('\n')[0])})`,
    );
    await reload();
    ok(await shown(), 'it stays on when the game opens again');
    await tapThrice(BADGE);
    ok(!(await shown()), 'another triple tap turns it off');
    await reload();
    ok(!(await shown()), 'and it stays off');
    await ctx.close();
  });

  // 9. Diagnostics mode (spec 14, issue 108): the frame rate in the left third of the screen, and while the game is
  //    still (waiting for the first touch, or paused) this launch's start-up times in the right third, counted from
  //    the page opening here since no launcher opened it. While playing, only the frame rate shows.
  job(async () => {
    const { ctx, page } = await fresh();
    await page.evaluate(() => localStorage.setItem('snakes.diagnostics', '1')); // as a triple tap leaves it
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'title');
    await pressPlay(page);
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
  });

  // 9b. The crossing recorder (spec 14, issue 200): in Diagnostics mode, a Round where no head crosses a body without
  //     a Bite keeps nothing; once a crossing is kept, Share crossing shows under the frame rate, only in Diagnostics
  //     mode, and where files can't be shared it copies the newest record.
  job(async () => {
    const { ctx, page } = await fresh('', { permissions: ['clipboard-read', 'clipboard-write'] });
    const button = () => page.evaluate(() => !document.getElementById('diag-crossing').hidden);
    const kept = () => page.evaluate(() => localStorage.getItem('snakes.crossings'));
    await page.evaluate(() => localStorage.setItem('snakes.diagnostics', '1'));
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'title');
    await pressPlay(page);
    await page.mouse.move(...RIGHT);
    await page.mouse.down();
    await waitFor(page, playing);
    await gameTime(page, 3);
    await page.mouse.up();
    ok((await kept()) === null && !(await button()), 'a Round with no crossing keeps nothing, and Share crossing stays hidden');
    const rec = { kind: 'snakes-crossing', format: 1, round: 9, seed: 7, steps: 1, catches: [] };
    await page.evaluate((r) => localStorage.setItem('snakes.crossings', JSON.stringify([r])), rec);
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'title');
    ok(await button(), 'with a crossing kept, Share crossing shows');
    await page.click('#diag-crossing');
    ok(await until(page, () => document.getElementById('diag-crossing').textContent === 'Copied'), 'a tap copies it, where files can\'t be shared');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    ok(copied === JSON.stringify(rec), 'the copy is the record');
    await page.evaluate(() => localStorage.removeItem('snakes.diagnostics'));
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'title');
    ok(!(await button()), 'with Diagnostics mode off, it never shows');
    await ctx.close();
  });

  // 10. The end of a Round ends every ability (spec 4.10): a clear, and a death that ends the Game, with every
  //     Snake given both abilities just before.
  job(async () => {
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
    await lastLife(page);
    await endRound(page, 'die');
    await waitFor(page, () => window.__game.state === 'over');
    ok((await anyLeft(page)) === 0, 'a failed Round ends every ability, behind the end screen');
    await ctx.close();
  });

  // 11. The title screen (spec 8.10, issue 51). A cold start opens it, over Round 1's Arena. A touch anywhere but its
  //     buttons does nothing, and neither does turning the iPad. Play fades into Round 1 waiting for its first touch,
  //     with the drawn hand and the version number.
  job(async () => {
    const { ctx, page } = await fresh('', { title: true });
    const showing = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && !el.hidden && el.getClientRects().length > 0; }, sel);
    ok((await state(page)) === 'title' && (await showing('#title')), 'a cold start opens the title screen');
    ok((await page.evaluate(() => window.__game.cur.n)) === 1, 'over Round 1');
    ok(!(await showing('#strip')) && !(await showing('#pausebtn')), 'with no top strip and no ⏸');
    ok(await showing('#version'), 'the version number shows on the title screen');
    const words = await page.evaluate(() => [...document.querySelectorAll('#title .t-head > div')].map((e) => e.textContent));
    ok(words.join(' / ') === 'The Game Where / Snakes / Eat Each Other', `the title reads "${words.join(' / ')}"`);
    // Where Play falls, on an iPad Air: in the middle when wider than tall, between a third and half of the way down
    // when taller (the owner on #126). Its center, as a fraction of the height.
    const playAt = () => page.evaluate(() => {
      const r = document.querySelector('.t-play button').getBoundingClientRect();
      return (r.top + r.height / 2) / innerHeight;
    });
    const wide = await playAt();
    ok(Math.abs(wide - 0.5) * H < 1, `wider than tall, Play is in the middle (${wide.toFixed(3)} of the height)`);
    await page.setViewportSize({ width: H, height: W });
    const tall = await until(page, () => { const r = document.querySelector('.t-play button').getBoundingClientRect(); const c = (r.top + r.height / 2) / innerHeight; return c >= 1 / 3 && c <= 1 / 2; });
    ok(tall, `taller than wide, Play is between a third and half of the way down (${(await playAt()).toFixed(3)})`);
    await page.setViewportSize({ width: W, height: H });
    await page.mouse.click(...RIGHT);
    await page.setViewportSize({ width: H, height: W }); // turning the iPad
    await sleep(300);
    await page.setViewportSize({ width: W, height: H });
    await sleep(300);
    ok((await state(page)) === 'title', 'a touch on it, and turning the iPad, leave the title screen as it is');
    await page.click('.t-play button');
    await waitFor(page, () => window.__game.state === 'waiting');
    ok((await page.evaluate(() => window.__game.cur.n)) === 1, 'Play leads to Round 1, waiting for its first touch');
    ok(await until(page, () => document.getElementById('title').hidden), 'and the title screen has gone');
    ok((await showing('#hand')) && (await showing('#version')) && (await showing('#strip')), 'with the drawn hand, the version number and the strip');
    await startRound(page);
    ok((await state(page)) === 'playing', 'and a new touch starts it');
    await ctx.close();
  });

  // 12. The slot (spec 8.10): the Best Score shows only in the Home Screen app. A browser tab keeps its Best stored but
  //     doesn't show it.
  job(async () => {
    const stored = () => localStorage.setItem('snakes.bestScore', JSON.stringify({ format: 1, score: 4321, round: 7 }));
    const slot = async (opts) => {
      const { ctx, page } = await fresh('', { title: true, ...opts });
      // The crown row's number and Round, or '' for an empty slot.
      const text = await page.evaluate(() => {
        const q = (sel) => document.querySelector('#title .t-slot ' + sel)?.textContent ?? '';
        return document.querySelector('#title .t-slot').children.length ? `${q('.num')} ${q('.word')} ${q('.of').trim()}` : '';
      });
      const kept = await page.evaluate(() => localStorage.getItem('snakes.bestScore'));
      await ctx.close();
      return { text, kept };
    };
    const app = await slot({ app: true, setup: stored });
    ok(app.text === '4,321 Best 7', `in the Home Screen app, the slot shows the Best and its Round (${app.text})`);
    const tab = await slot({ setup: stored });
    ok(tab.text === '' && JSON.parse(tab.kept)?.score === 4321, 'in a browser tab on a laptop, the slot is empty and the Best stays stored');
    const none = await slot({ app: true });
    ok(none.text === '', 'in the Home Screen app with no Best yet, the slot is empty');
  });

  // 13. Share (spec 8.10) sends the published game's address and a short phrase, nothing else, even from a
  //     Preview Build with a testing aid in the address. With no Share sheet, it copies the address and says so.
  job(async () => {
    const SENT = { text: 'Play Snakes!', url: 'https://djspoons.github.io/snakes/game/?from=share' };
    const recordShare = () => {
      window.__shared = [];
      navigator.share = async (data) => void window.__shared.push(data);
    };
    const { ctx, page } = await fresh('preview/?x=1', { title: true, setup: recordShare });
    await page.click('.t-share button');
    const shared = await page.evaluate(() => window.__shared);
    ok(JSON.stringify(shared) === JSON.stringify([SENT]), `Share opens the Share sheet with the game's address, marked as shared (${JSON.stringify(shared)})`);
    ok((await state(page)) === 'title', 'and stays on the title screen');
    await ctx.close();

    const noSheet = () => {
      delete Navigator.prototype.share;
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => void window.__copied.push(t) } });
    };
    const c = await fresh('', { title: true, setup: noSheet });
    await c.page.click('.t-share button');
    ok(await until(c.page, () => !document.querySelector('.t-note').hidden), 'with no Share sheet, Share says "Link copied"');
    ok(JSON.stringify(await c.page.evaluate(() => window.__copied)) === JSON.stringify([SENT.url]), 'and the address is what it copied');
    await c.ctx.close();

    // Firefox on Android opens the Share sheet once, but its answer never comes, and until a restart it refuses every
    // share after that as one already in progress. Share copies the address then, rather than doing nothing.
    const stuckSheet = () => {
      window.__shared = [];
      window.__copied = [];
      navigator.share = (data) => {
        window.__shared.push(data);
        return window.__shared.length === 1
          ? new Promise(() => {})
          : Promise.reject(new DOMException('A share is already in progress', 'InvalidStateError'));
      };
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => void window.__copied.push(t) } });
    };
    const s = await fresh('', { title: true, setup: stuckSheet });
    await s.page.click('.t-share button');
    await s.page.click('.t-share button');
    ok(await until(s.page, () => !document.querySelector('.t-note').hidden), 'when the Share sheet stops opening, Share says "Link copied"');
    ok(JSON.stringify(await s.page.evaluate(() => window.__copied)) === JSON.stringify([SENT.url]), 'and the address is what it copied');
    await s.ctx.close();

    // Closing the Share sheet without sharing copies nothing.
    const closedSheet = () => {
      window.__copied = [];
      navigator.share = () => Promise.reject(new DOMException('Share canceled', 'AbortError'));
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => void window.__copied.push(t) } });
    };
    const x = await fresh('', { title: true, setup: closedSheet });
    await x.page.click('.t-share button');
    await sleep(300); // a chance for a copy that mustn't happen
    ok(
      (await x.page.evaluate(() => window.__copied.length === 0 && document.querySelector('.t-note').hidden)),
      'closing the Share sheet without sharing copies nothing'
    );
    await x.ctx.close();
  });

  // 14. The About card (spec 8.10) opens from the title screen, shows What's new (issue 169), links the game's site, the
  //     licenses (Nunito's too, issue 311) and the repository, and closes with Close, a tap outside it or Escape. About and Play answer the keyboard
  //     too, Enter and Space, and while the card is open nothing behind it can be reached (Copilot on #126).
  job(async () => {
    const { ctx, page } = await fresh('', { title: true });
    const open = () => page.evaluate(() => document.getElementById('about').open);
    await page.click('#t-about button');
    ok(await open(), 'About opens the About card');
    const links = await page.evaluate(() => [...document.querySelectorAll('#about a')].map((a) => a.href));
    const site = 'https://djspoons.github.io/snakes/';
    ok(
      links.length === 7 && links.filter((h) => h === site).length === 1 && links.filter((h) => h.startsWith('https://github.com/')).length === 6 && links.some((h) => h.endsWith('/LICENSES/OFL-1.1.txt')),
      `its links go to the game's site, the licenses and the repository (${links.length})`
    );
    const news = await page.evaluate(() => [...document.querySelectorAll('#about .news li')].map((li) => li.textContent));
    ok(JSON.stringify(news) === JSON.stringify(CHANGES.slice(0, 3)), `What's new lists the newest three changes, newest first (${news.length})`);
    await page.click('#about .c-close');
    ok(!(await open()), 'Close closes it');
    await page.click('#t-about button');
    await page.mouse.click(20, H / 2);
    ok(!(await open()) && (await state(page)) === 'title', 'so does a tap outside it, back to the title screen');
    // VoiceOver and the keyboard press a button with a click, not a pointerdown.
    await page.focus('#t-about button');
    await page.keyboard.press('Enter');
    ok(await open(), 'the keyboard presses About too');
    // While the card is open, nothing behind it can be reached: Play can't take focus, so Enter presses what has it in
    // the card (nothing: the focus is on the card itself).
    const onPlay = await page.evaluate(() => {
      const play = document.querySelector('.t-play button');
      play.focus();
      return document.activeElement === play;
    });
    await page.keyboard.press('Enter');
    await sleep(500);
    ok(!onPlay && (await state(page)) === 'title', 'while the card is open, the keyboard cannot reach Play behind it');
    if (!(await open())) await page.click('#t-about button');
    await page.keyboard.press('Escape');
    ok(!(await open()), 'Escape closes the card');
    ok(await page.evaluate(() => document.activeElement === document.querySelector('#t-about button')), 'and the focus goes back to About');
    await page.focus('#t-about button'); // focus waits on About, …
    await page.evaluate(() => document.querySelector('.t-play button').click()); // … Play is pressed, …
    await page.keyboard.press('Enter'); // … and Enter comes during the fade
    ok(await until(page, () => window.__game.state === 'waiting'), 'Play leads on to Round 1 waiting');
    ok(!(await open()), 'and the keyboard cannot open About while the title screen fades');
    await ctx.close();
    // On a phone on its side the card is taller than the screen, and a finger scrolls it (Macroscope on #170).
    const p = await fresh('', { title: true, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    await p.page.click('#t-about button');
    const cdp = await p.ctx.newCDPSession(p.page);
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 422, y }] });
    await touch('touchStart', 300);
    for (let y = 290; y >= 100; y -= 10) await touch('touchMove', y);
    await touch('touchEnd');
    const top = await p.page.evaluate(() => document.querySelector('#about .t-card').scrollTop);
    ok(top > 0, `on a short screen, a finger scrolls the About card (${top} px)`);
    await p.ctx.close();
    // Space too: Input takes Space for Boost on the window, but not from the title screen's buttons.
    const k = await fresh('', { title: true });
    await k.page.focus('.t-play button');
    await k.page.keyboard.press('Space');
    ok(await until(k.page, () => window.__game.state === 'waiting'), 'Space presses Play');
    await k.ctx.close();
  });

  // 15. Where a Game leads back to the title screen (spec 8.6, 8.9): Exit on the end screen, and Exit while paused,
  //     which asks first. With ?round=, Exit starts the Game straight away, as the first Game did.
  job(async () => {
    const endGame = async (page) => {
      await startRound(page);
      await lastLife(page);
      await endRound(page, 'die');
      await waitFor(page, () => window.__game.state === 'over');
      await page.click('#end .pbtn.ready');
    };
    const { ctx, page } = await fresh();
    await endGame(page);
    ok(await until(page, () => window.__game.state === 'title' && window.__game.cur.n === 1), 'Exit on the end screen leads to the title screen, over Round 1');
    ok((await page.evaluate(() => window.__game.game.lives)) === LIVES_START, `with a new Game that has ${LIVES_START} Lives`);
    await pressPlay(page);
    await pauseButton(page);
    await exitGame(page);
    ok(await until(page, () => window.__game.state === 'title'), 'Exit, then Exit on the card, leads to the title screen');
    await ctx.close();

    const r = await fresh('?round=2');
    await endGame(r.page);
    ok(await until(r.page, () => window.__game.state === 'waiting' && window.__game.cur.n === 2), '?round=2: Exit starts the Game at Round 2, with no title screen');
    await r.ctx.close();
  });

  // 15b. "Exit this Game?" (spec 8.6): every way off the card but its Exit keeps the Game.
  job(async () => {
    const { ctx, page } = await fresh();
    const asking = (page) => page.evaluate(() => document.getElementById('exit').open);
    const pauseShows = async (page) => (await page.isVisible('#center .exit')) && (await state(page)) === 'paused' && !(await asking(page));
    await startRound(page);
    await pauseButton(page);
    await page.dblclick('#center .exit');
    ok((await asking(page)) && !(await page.isVisible('#center .exit')), "Exit shows the card in the pause screen's place, and a double tap does no more");
    await page.waitForSelector('#exit.ready');
    ok((await asking(page)) && (await state(page)) === 'paused', 'the Round stays paused while the card asks');
    await page.mouse.click(15, H / 2);
    ok(await pauseShows(page), 'a tap outside the card goes back to the pause screen');
    await askExit(page);
    await page.keyboard.press('Escape');
    ok(await pauseShows(page), 'and so does Escape');
    await askExit(page);
    await page.click('#exit.ready .resume');
    ok((await until(page, playing)) && !(await asking(page)), 'Keep playing on the card goes straight back to the Round');
    await ctx.close();
  });

  // 16. Diagnostics mode on the title screen (spec 14): a triple tap on "Snakes" turns it on, and the start-up times
  //     show there, since the game is still.
  job(async () => {
    const { ctx, page } = await fresh('', { title: true });
    const b = await page.locator('#title .t-name').boundingBox();
    for (let i = 0; i < 3; i++) await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    ok(await page.evaluate(() => !document.getElementById('diag').hidden), 'a triple tap on "Snakes" turns Diagnostics mode on');
    ok(await until(page, () => !document.getElementById('diag-startup').hidden), 'and the start-up times show on the title screen');
    ok((await state(page)) === 'title', 'the taps leave the title screen as it is');
    await ctx.close();
  });

  // 17. Counts (spec 16): what's sent to GoatCounter, to which site, and with what. Only pages at the published
  //     addresses send them, never with a testing aid; a launch counts once per browsing session; a shared link's
  //     marker counts once and leaves the address.
  job(async () => {
    const { ctx, page, sent, names } = await onPages('game/?x=1');
    ok(await arrives(sent, 'launch-browser'), 'a launch in a browser tab is counted as launch-browser');
    const launch = sent.find((c) => c.p === 'launch-browser');
    ok(launch.site === 'snakes' && launch.e === 'true', `to the game's site, as an event (${JSON.stringify(launch)})`);
    ok(Number(launch.s) > 0 && !('q' in launch) && !('r' in launch), "with the screen's width, and never the query string or the referrer");
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'title');
    await settle();
    ok(names().filter((n) => n === 'launch-browser').length === 1, 'a reload is not another launch');
    await pressPlay(page);
    ok(await arrives(sent, 'game-started'), 'Play counts game-started');
    ok(!('s' in sent.find((c) => c.p === 'game-started')), 'with no screen width: only launches send it');
    await startRound(page);
    await pauseButton(page);
    await exitGame(page);
    ok(await arrives(sent, 'game-left-round-1'), 'Exit in Round 1 counts game-left-round-1');
    await waitFor(page, () => window.__game.state === 'title');
    await pressPlay(page);
    await startRound(page);
    await endRound(page, 'die'); // with a Life left: Round 1 again
    await nextRoundWaits(page);
    await settle();
    ok(!names().some((n) => n.startsWith('game-ended')), 'spending a Life counts nothing');
    await startRound(page);
    await lastLife(page);
    await endRound(page, 'die');
    await waitFor(page, () => window.__game.state === 'over');
    ok(await arrives(sent, 'game-ended-round-1'), 'failing Round 1 with no Life left counts game-ended-round-1');
    ok(names().filter((n) => n === 'game-started').length === 2, 'each Game started counts once');
    await ctx.close();
  });
  job(async () => {
    const a = await onPages('game/', { app: true });
    ok(await arrives(a.sent, 'launch-app'), 'a launch in the Home Screen app is counted as launch-app');
    await a.ctx.close();

    const p = await onPages('preview/', { play: true });
    ok(await arrives(p.sent, 'game-started'), 'a Preview Build counts too');
    ok(p.sent.length > 0 && p.sent.every((c) => c.site === 'snakes-preview'), `but to the Preview Builds' site (${[...new Set(p.sent.map((c) => c.site))]})`);
    await p.page.goto('https://djspoons.github.io/snakes/game/');
    for (const end = Date.now() + 10_000; !p.sent.some((c) => c.p === 'launch-browser' && c.site === 'snakes') && Date.now() < end; ) await sleep(50);
    ok(p.sent.some((c) => c.p === 'launch-browser' && c.site === 'snakes'), "the game opened after a Preview Build in the same tab counts its own launch, to the game's site");
    await p.ctx.close();

    for (const aid of ['?round=2', '?sim=easy', '?screen=title', '?as=app', '?best=600']) {
      const t = await onPages('game/' + aid);
      await settle();
      ok(t.sent.length === 0, `a page opened with ${aid} counts nothing (${t.names()})`);
      if (aid === '?round=2') {
        await t.page.goto('https://djspoons.github.io/snakes/game/');
        ok(await arrives(t.sent, 'launch-browser'), 'and the game opened after it in the same tab still counts its launch');
      }
      await t.ctx.close();
    }
  });
  job(async () => {
    // Share counts once it's shared, not when the Share sheet is closed without sharing.
    const sheet = () => {
      window.__share = 'ok';
      navigator.share = async () => {
        if (window.__share !== 'ok') throw new DOMException('closed', 'AbortError');
      };
    };
    const { ctx, page, sent, names } = await onPages('game/', { setup: sheet });
    await page.evaluate(() => (window.__share = 'closed'));
    await page.click('.t-share button');
    await settle();
    ok(!names().includes('link-shared'), 'closing the Share sheet without sharing counts nothing');
    await page.evaluate(() => (window.__share = 'ok'));
    await page.click('.t-share button');
    ok(await arrives(sent, 'link-shared'), 'sharing counts link-shared');
    await ctx.close();

    const s = await onPages('game/?from=share');
    ok(await arrives(s.sent, 'shared-link-opened'), 'opening a shared link counts shared-link-opened');
    ok((await s.page.evaluate(() => location.href)) === 'https://djspoons.github.io/snakes/game/', 'and takes the marker out of the address');
    await s.page.reload();
    await waitFor(s.page, () => window.__game?.state === 'title');
    await settle();
    ok(s.names().filter((n) => n === 'shared-link-opened').length === 1, 'so a reload does not count it again');
    await s.ctx.close();
  });
  job(async () => {
    // Offline, a Count is not sent, and not kept: nothing tries the network then (spec 10), and nothing goes once the
    // connection comes back. Diagnostics mode says whether Counts are sent.
    // The counting line is the readout's last: the drawing times' line comes before it once a frame has been measured.
    const diag = () => localStorage.setItem('snakes.diagnostics', '1');
    const { ctx, page, sent, names } = await onPages('game/', { setup: diag });
    await arrives(sent, 'launch-browser');
    const line = () => page.evaluate(() => document.getElementById('diag').textContent.split('\n').at(-1));
    ok((await line()) === 'counting on', `Diagnostics mode shows that Counts are sent (${await line()})`);
    await ctx.setOffline(true);
    await pressPlay(page);
    await settle();
    ok(!names().includes('game-started'), 'offline, a Count is not sent');
    await ctx.setOffline(false);
    await settle();
    ok(!names().includes('game-started'), 'nor once the connection comes back');
    await ctx.close();

    const local = await fresh('', { title: true, setup: diag });
    const localLine = await local.page.evaluate(() => document.getElementById('diag').textContent.split('\n').at(-1));
    ok(localLine === 'counting off', `away from GitHub Pages, Diagnostics mode says counting is off (${localLine})`);
    await local.ctx.close();
  });

  // 18. The Round start's drawn demos (spec 8.5, issue 50): Round 1's hand alone; in Round 2, Boost: a second hand
  //     held beside the dragging one; nothing from Round 3. For a mouse or trackpad, an arrow pointer in place of the
  //     dragging hand and the Space key in place of the second. They hide while paused, come back while the Round
  //     still waits, and go at the first touch.
  job(async () => {
    // Which demos show, as e.g. 'hand hand2': the dragging hand ('hand', or 'arrow' where the arrow pointer is
    // drawn), the second hand ('hand2') and the Space key ('key').
    const demos = (page) => page.evaluate(() => ['hand', 'hand2', 'key']
      .filter((id) => { const el = document.getElementById(id); return !el.hidden && el.getClientRects().length > 0; })
      .map((id) => (id === 'hand' && document.querySelector('#hand svg.arrow') ? 'arrow' : id))
      .join(' '));
    const clearInto = async (page, n) => {
      await endRound(page, 'clear');
      await nextRoundWaits(page);
      ok((await page.evaluate(() => window.__game.cur.n)) === n, `a clear leads to Round ${n}, waiting`);
    };

    // With a finger, from Play on.
    const { ctx, page } = await fresh('', { hasTouch: true, title: true });
    await page.tap('.t-play button');
    await waitFor(page, () => window.__game.state === 'waiting');
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const tap = async () => {
      await touch('touchStart', [RIGHT]);
      await touch('touchEnd', []);
    };
    ok((await demos(page)) === 'hand', `after a finger, Round 1 shows the drawn hand alone (${await demos(page)})`);
    await tap();
    await waitFor(page, playing);
    await clearInto(page, 2);
    ok((await demos(page)) === 'hand hand2', `after a finger, Round 2 shows the drawn hand and a second hand (${await demos(page)})`);
    await tap();
    await waitFor(page, playing);
    ok((await demos(page)) === '', 'the first touch takes them away');
    await clearInto(page, 3);
    ok((await demos(page)) === '', `Round 3 shows none (${await demos(page)})`);
    await ctx.close();

    // With a mouse, from Play on.
    const m = await fresh();
    ok((await demos(m.page)) === 'arrow', `after a mouse, Round 1 shows the arrow pointer alone (${await demos(m.page)})`);
    await startRound(m.page);
    await clearInto(m.page, 2);
    ok((await demos(m.page)) === 'arrow key', `after a mouse, Round 2 shows the arrow pointer and the Space key (${await demos(m.page)})`);
    await m.ctx.close();

    // ?round=2, before any press: the device's main pointer decides. A laptop's is a mouse or trackpad.
    const d = await fresh('?round=2');
    ok((await demos(d.page)) === 'arrow key', `?round=2 on a laptop, before any press, shows the arrow pointer and the Space key (${await demos(d.page)})`);
    await d.ctx.close();

    // On a touch screen, the hands. ⏸ hides them, and back to waiting, after the mouse that pressed Keep playing, the
    // arrow pointer and the Space key.
    const r = await fresh('?round=2', { hasTouch: true });
    ok((await demos(r.page)) === 'hand hand2', `?round=2 on a touch screen, before any press, shows the hands (${await demos(r.page)})`);
    await pauseButton(r.page);
    ok((await demos(r.page)) === '', 'paused, none show');
    await keepPlaying(r.page);
    await waitFor(r.page, () => window.__game.state === 'waiting');
    ok(await until(r.page, () => !document.getElementById('key').hidden), 'back to waiting, they come back, with the Space key after the mouse');
    ok((await demos(r.page)) === 'arrow key', `the arrow pointer and the Space key (${await demos(r.page)})`);
    await r.ctx.close();
  });

  // 19. The slot's install steps (spec 8.10, issue 142). In a browser tab where the game can be installed, the slot says
  //     what installing gives and has a button: on an iPad it opens the steps card, which names the buttons to tap and
  //     closes like About. In the Home Screen app it never shows, even with no Best. On Android, once the browser offers
  //     its own install prompt, the button opens that instead, once; if it installs, the slot says to open it from the
  //     Home Screen, and if not, the button opens the steps. Opening them is counted once per browsing session (spec 16).
  job(async () => {
    const iPad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
      setup: () => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }) };
    const android = { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36' };
    const slotText = (page) => page.evaluate(() => document.querySelector('#title .t-slot').textContent.replace(/\s+/g, ' ').trim());
    const cardOpen = (page) => page.evaluate(() => document.getElementById('install').open);

    const ipad = await fresh('', { title: true, ...iPad });
    ok(/Best Score/.test(await slotText(ipad.page)) && (await ipad.page.evaluate(() => document.querySelector('.t-slot .t-add')?.getClientRects().length > 0)),
      `in Safari on an iPad, the slot says installing keeps the Best Score, with a button (${await slotText(ipad.page)})`);
    await ipad.page.click('.t-slot .t-add');
    const steps = await ipad.page.evaluate(() => [...document.querySelectorAll('#install .steps li')].map((li) => li.textContent));
    ok((await cardOpen(ipad.page)) && /Share/.test(steps[0]) && steps.some((s) => /Add to Home Screen/.test(s)) && /Home Screen/.test(steps.at(-1)),
      `it opens the steps: Share, Add to Home Screen, then open it from the Home Screen (${steps.length} steps)`);
    await ipad.page.click('#install .c-close');
    ok(!(await cardOpen(ipad.page)) && (await state(ipad.page)) === 'title', 'Close closes the steps, back to the title screen');
    await ipad.ctx.close();

    const app = await fresh('', { title: true, app: true, ...iPad });
    ok((await slotText(app.page)) === '', 'in the Home Screen app, the slot never offers to install');
    await app.ctx.close();

    // Chrome on Android, at a version folder's address, where the page links the manifest. The browser's install prompt
    // is played by an event standing in for it, answered `outcome`.
    const offer = (outcome) => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = async () => (window.__prompted = (window.__prompted || 0) + 1);
      e.userChoice = Promise.resolve({ outcome, platform: 'web' });
      dispatchEvent(e);
    };
    const yes = await fresh('v1/', { title: true, ...android });
    ok(/Install/.test(await slotText(yes.page)), `in Chrome on Android, the slot offers to install (${await slotText(yes.page)})`);
    await yes.page.evaluate(offer, 'accepted');
    await yes.page.click('.t-slot .t-add');
    ok(await until(yes.page, () => window.__prompted === 1 && /Home Screen/.test(document.querySelector('#title .t-slot').textContent)),
      'once the browser offers its prompt, the button opens it, and after installing the slot says to open it from the Home Screen');
    ok(!(await cardOpen(yes.page)), 'and no steps card opens');
    await yes.ctx.close();
    const no = await fresh('v1/', { title: true, ...android });
    await no.page.evaluate(offer, 'dismissed');
    await no.page.click('.t-slot .t-add');
    await until(no.page, () => window.__prompted === 1);
    await no.page.click('.t-slot .t-add');
    ok((await no.page.evaluate(() => window.__prompted)) === 1 && (await cardOpen(no.page)), 'turned down, the prompt opens only once: the button then opens the steps');
    await no.ctx.close();

    const counted = await onPages('game/', iPad);
    await counted.page.click('.t-slot .t-add');
    ok(await arrives(counted.sent, 'install-opened'), 'opening the steps sends install-opened');
    await counted.page.click('#install .c-close');
    await counted.page.click('.t-slot .t-add');
    await settle();
    ok(counted.names().filter((n) => n === 'install-opened').length === 1, 'once per browsing session');
    await counted.ctx.close();
  });

  // 20. Lives (spec 6.5, 7, 8.4, 8.5, 8.7, 8.9; issue 124). A failure with a Life left spends it and shows the "life
  //     lost" card, not the end screen, then the same Round comes again, waiting; a retry of the first Round shows the
  //     hand and the version number again. Spending a Life saves no Best Score; the failure after the last one ends the
  //     Game, which saves it. A Round that's a multiple of LIFE_EVERY earns one on its card, and ?round=N starts with
  //     the Lives earned before N.
  const strip = (page) => page.evaluate(() => Number(document.querySelector('#lives .n').textContent));
  const lives = (page) => page.evaluate(() => window.__game.game.lives);
  job(async () => {
    const showing = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && !el.hidden && el.getClientRects().length > 0; }, sel);
    const read = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('snakes.bestScore')));
    const { ctx, page } = await fresh();
    ok((await lives(page)) === LIVES_START && (await strip(page)) === LIVES_START, `a new Game starts with ${LIVES_START} Lives, shown in the strip`);
    await startRound(page);
    await endRound(page, 'die');
    ok(await until(page, () => document.querySelector('#center .lost') !== null, undefined, 30), 'dying with a Life left shows the "life lost" card');
    ok(!(await showing(page, '#end')) && (await lives(page)) === LIVES_START - 1, 'not the end screen, and the Life is spent');
    ok(await until(page, (n) => Number(document.querySelector('#lives .n').textContent) === n, LIVES_START - 1, 30), 'the strip shows one Life fewer');
    await nextRoundWaits(page);
    ok(await page.evaluate(() => window.__game.cur.n === 1 && !window.__game.game.over), 'then Round 1 comes again, waiting for its first touch');
    ok((await showing(page, '#hand')) && (await showing(page, '#version')), 'a retry of the first Round shows the drawn hand and the version number again');
    await startRound(page);
    await endRound(page, 'clear');
    await nextRoundWaits(page);
    // A Best lower than the Score, so that a save while spending a Life would show.
    await page.evaluate(() => localStorage.setItem('snakes.bestScore', JSON.stringify({ format: 1, score: 1, round: 1 })));
    const score = await page.evaluate(() => window.__game.game.score);
    await startRound(page);
    await endRound(page, 'die');
    await nextRoundWaits(page);
    const best = await read(page);
    ok(best?.score === 1 && best?.round === 1, `spending a Life saves no Best Score (${JSON.stringify(best)})`);
    ok(await page.evaluate((s) => window.__game.cur.n === 2 && window.__game.game.score === s, score), 'and Round 2 comes again, with the Score carried through');
    while ((await lives(page)) > 0) {
      await startRound(page);
      await endRound(page, 'die');
      await nextRoundWaits(page);
    }
    ok((await strip(page)) === 0, 'with no Lives left, the strip shows 0');
    await startRound(page);
    await endRound(page, 'die');
    await waitFor(page, () => window.__game.state === 'over', undefined, 30);
    const saved = await read(page);
    ok((await showing(page, '#end')) && saved?.score === score && saved?.round === 2, `the failure after the last Life ends the Game, which saves the Best with its Round (${JSON.stringify(saved)})`);
    await ctx.close();
  });
  job(async () => {
    // A time out with a Life left: the card has the clock, and the timed Round comes again.
    const { ctx, page } = await fresh('?round=9');
    await startRound(page);
    await endRound(page, 'bell'); // the clock runs out
    ok(await until(page, () => document.querySelector('#center .lost .clock') !== null, undefined, 30), 'running out of time with a Life left shows the card with the clock');
    await nextRoundWaits(page);
    ok(await page.evaluate(() => window.__game.cur.n === 9 && !window.__game.game.over), 'and the Round comes again');
    await ctx.close();
  });
  job(async () => {
    // A Round that's a multiple of LIFE_EVERY earns a Life on its card; ?round=N starts with those earned before N.
    const { ctx, page } = await fresh(`?round=${LIFE_EVERY}`);
    ok((await lives(page)) === LIVES_START, `?round=${LIFE_EVERY} starts with ${LIVES_START} Lives: none earned before it`);
    await startRound(page);
    await endRound(page, 'clear');
    ok(await until(page, () => document.querySelector('#center .earn') !== null, undefined, 30), `clearing Round ${LIFE_EVERY} adds an "Extra life" row to its card`);
    ok(await until(page, (n) => Number(document.querySelector('#lives .n').textContent) === n, LIVES_START + 1, 60), 'whose Life lands in the strip');
    await nextRoundWaits(page);
    ok(await page.evaluate(([n, l]) => window.__game.cur.n === n + 1 && window.__game.game.lives === l, [LIFE_EVERY, LIVES_START + 1]), 'and the Game goes on with it');
    await ctx.close();
    const later = await fresh(`?round=${2 * LIFE_EVERY + 1}`);
    ok((await lives(later.page)) === LIVES_START + 2 && (await strip(later.page)) === LIVES_START + 2, `?round=${2 * LIFE_EVERY + 1} starts with ${LIVES_START + 2} Lives`);
    await later.ctx.close();
  });

  // 21. Receiving Charms (spec 8.11, issue 164). In the Home Screen app, a Charm link's new egg arrives with a card and
  //     only Add egg, then stands on the shelf and is kept; the same link again arrives silently, and your own egg is
  //     ignored with a fading line. A link the game can't read opens the game as usual, with that line. Past
  //     CHARM_SHELF_MAX, the oldest goes. A browser tab saves the egg, shows its card (Copy egg link, which copies the
  //     link, then the two pictures; on Android, adding Snakes first), and never a shelf. A testing aid or a Preview Build keeps nothing. Paste reads the clipboard, or where the browser
  //     refuses, opens a box to paste into. The Charm page forwards to the game keeping its fragment, and the marker
  //     counts charm-link-opened once and leaves the address.
  const PINK = { color: 'ff5d8f', tag: 'k3x9q2' };
  const BLUE = { color: '4cc9f0', tag: 'b1u3e0' };
  const hash = (egg) => charmLink(egg).slice(charmLink(egg).indexOf('#'));
  const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('snakes.charms')));
  const visible = (page, sel) => page.evaluate((q) => {
    const el = document.querySelector(q);
    return el?.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  }, sel);
  const cardOpen = (page) => page.evaluate(() => document.getElementById('charm').open);
  const shelfEggs = (page) => page.evaluate(() => document.querySelectorAll('#title .t-shelf .eggs .egg').length);
  const toast = (page) => page.evaluate(() => { const t = document.querySelector('#title .t-toast'); return t.hidden ? '' : t.textContent; });
  // Each part below is a job of its own.
  job(async () => {
    const app = await fresh('' + hash(PINK), { title: true, app: true });
    await waitFor(app.page, () => document.getElementById('charm').open);
    ok((await visible(app.page, '#charm .c-what')), 'the card says, under the egg, what eggs are for');
    ok(/friend sent you an egg/.test(await app.page.evaluate(() => document.querySelector('#charm h2').textContent)) && (await visible(app.page, '#charm .c-keep'))
      && !(await visible(app.page, '#charm .c-ways')) && !(await visible(app.page, '#charm .c-close')),
      'in the Home Screen app, a new egg arrives with its card and only Add egg');
    ok(JSON.stringify((await kept(app.page)).received) === JSON.stringify([PINK]), 'and is kept under snakes.charms');
    await app.page.mouse.click(5, 5); // a tap outside the card
    ok(await cardOpen(app.page), 'a tap outside the card does not close it: only Add egg does');
    await app.page.click('#charm .c-keep');
    ok(!(await cardOpen(app.page)) && (await shelfEggs(app.page)) === 1 && (await visible(app.page, '#title .t-shelf .plank')) && (await visible(app.page, '#t-paste button')) && !(await visible(app.page, '#t-paste .t-hint')),
      'after Add egg, it stands on the shelf, and the paste button shows without its hint');
    await app.page.reload();
    await waitFor(app.page, () => window.__game?.state === 'title');
    await settle();
    ok(!(await cardOpen(app.page)) && (await shelfEggs(app.page)) === 1, 'opening the same link again arrives silently, and changes nothing');
    await app.page.evaluate((own) => localStorage.setItem('snakes.charms', JSON.stringify({ format: 1, own, received: [] })), BLUE);
    await app.page.goto(origin + '/' + hash(BLUE));
    await app.page.reload();
    await waitFor(app.page, () => window.__game?.state === 'title');
    ok(!(await cardOpen(app.page)) && /own egg/.test(await toast(app.page)) && (await kept(app.page)).received.length === 0, 'your own egg coming back is ignored, with a short line');
    await app.page.goto(origin + '/#c=MS5lZ2cuRkY1RDhGLmszeDlxMg'); // 1.egg.FF5D8F.k3x9q2: a color in capitals
    await app.page.reload();
    await waitFor(app.page, () => window.__game?.state === 'title');
    ok(/didn.t work/.test(await toast(app.page)) && !(await cardOpen(app.page)), 'a link the game can\'t read opens the title screen as usual, with a short line');
    ok(await until(app.page, () => document.querySelector('#title .t-toast').hidden, null, 6), 'which fades after a few seconds');
    await app.page.click('.t-play button');
    ok(await until(app.page, () => window.__game.state === 'waiting'), 'and blocks nothing: Play still plays');
    await app.ctx.close();

    const full = Array.from({ length: CHARM_SHELF_MAX }, (_, i) => ({ color: '00ff00', tag: 'e' + String(i).padStart(5, '0') }));
    const many = await fresh(hash(PINK), { title: true, app: true, setup: `localStorage.setItem('snakes.charms', ${JSON.stringify(JSON.stringify({ format: 1, own: null, received: full }))})` });
    await waitFor(many.page, () => document.getElementById('charm').open);
    const r = (await kept(many.page)).received;
    ok(r.length === CHARM_SHELF_MAX && r[0].tag === full[1].tag && r.at(-1).tag === PINK.tag, `past CHARM_SHELF_MAX, the oldest goes (${r.length} kept)`);
    await many.ctx.close();

    const unreadable = await fresh(hash(PINK), { title: true, app: true, setup: () => localStorage.setItem('snakes.charms', '{"format": 9}') });
    await waitFor(unreadable.page, () => document.getElementById('charm').open);
    ok((await unreadable.page.evaluate(() => localStorage.getItem('snakes.charms'))) === '{"format": 9}', 'a value this version can\'t read is left untouched');
    await unreadable.ctx.close();

  });
  job(async () => {
    const iPad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
      setup: () => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }) };
    const tab = await fresh(hash(PINK), { title: true, ...iPad, permissions: ['clipboard-read', 'clipboard-write'] });
    await waitFor(tab.page, () => document.getElementById('charm').open);
    ok((await visible(tab.page, '#charm .c-copy')) && !(await visible(tab.page, '#charm .c-back')) && !(await visible(tab.page, '#charm .c-ways'))
      && !(await visible(tab.page, '#charm .c-keep')) && !(await visible(tab.page, '#charm .c-then')),
      'in Safari on an iPad, the egg page asks nothing: one Copy egg link button, and nothing else');
    ok(!(await visible(tab.page, '#title')) && !(await visible(tab.page, '#game')) && !(await visible(tab.page, '#charm .c-close')),
      'with no title screen or Arena behind it, and no Close');
    ok(!(await visible(tab.page, '#charm .c-what')), 'without the line about eggs, which is for the Home Screen app\'s card');
    ok(JSON.stringify((await kept(tab.page)).received) === JSON.stringify([PINK]) && JSON.stringify((await kept(tab.page)).unseen) === JSON.stringify([PINK.tag]),
      'the tab saves the egg, marked unseen for the app');
    await tab.page.keyboard.press('Escape');
    await tab.page.mouse.click(5, 5);
    await tab.page.keyboard.press('Space');
    await settle();
    ok((await cardOpen(tab.page)) && (await state(tab.page)) === 'title', 'Escape, a tap beside it, or Space neither closes the egg page nor starts a Game');
    const eggBox = () => tab.page.evaluate(() => { const r = document.querySelector('#charm .c-egg').getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); });
    const eggAt = await eggBox();
    await tab.page.click('#charm .c-copy');
    ok(await until(tab.page, async (link) => (await navigator.clipboard.readText()) === link, charmLink(PINK)),
      'Copy egg link copies the egg\'s Charm link');
    ok(await until(tab.page, () => [...document.querySelectorAll('#charm .c-then .c-pic')].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible').length === 2
      && !document.querySelector('#charm .c-copy').getClientRects().length),
      'then two pictures take the button\'s place: Open the Snakes app, then Tap Paste link');
    ok((await visible(tab.page, '#charm .c-back')) && /No Snakes app/.test(await tab.page.evaluate(() => document.querySelector('#charm .c-get').textContent)),
      'with No Snakes app? Get Snakes below them');
    ok((await eggBox()) === eggAt && !(await visible(tab.page, '#charm .c-byhand')), `and the egg stays just where it was (${eggAt})`);
    // Safari in landscape on an iPad mini, toolbars and all: the whole page fits, with nothing to scroll to.
    await tab.page.setViewportSize({ width: 1133, height: 620 });
    ok(await until(tab.page, () => {
      const card = document.querySelector('#charm .t-card');
      return card.scrollHeight <= card.clientHeight + 1 && document.querySelector('#charm .c-get').getBoundingClientRect().bottom <= innerHeight;
    }), 'in Safari in landscape on an iPad mini, the whole egg page fits, No Snakes app? included, with no scrolling');
    await tab.page.setViewportSize({ width: W, height: H });
    await tab.page.click('#charm .c-back');
    ok(await until(tab.page, () => document.getElementById('install').open && document.getElementById('charm').open), 'Get Snakes opens the install steps over the egg page');
    ok(/Save this egg/.test(await tab.page.evaluate(() => document.querySelector('#install .why').textContent)), 'saying they save the egg');
    await tab.page.click('#install .c-close');
    ok(await until(tab.page, () => !document.getElementById('install').open && document.getElementById('charm').open), 'and closing them comes back to the egg page');
    await tab.page.reload();
    await waitFor(tab.page, () => window.__game?.state === 'title');
    ok(await until(tab.page, () => document.getElementById('charm').open && document.querySelector('#charm .c-copy').getClientRects().length > 0),
      'a reload shows the egg page again, at Copy egg link, though the tab kept the egg already');
    ok((await tab.page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'snakes.charms' && k.startsWith('snakes.')).join())) === '',
      'and the tab keeps nothing else about it');
    // ?screen= holds the egg page with its picker on top, still working, though the page covers everything else.
    await tab.page.goto(origin + '/?screen=charm-tab');
    await waitFor(tab.page, () => document.getElementById('charm').open && document.getElementById('screenpick'));
    const next = await tab.page.locator('#screenpick button').last().boundingBox();
    ok((await tab.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [next.x + next.width / 2, next.y + next.height / 2])) === '▶',
      'with ?screen=, the screens picker shows over the egg page, and can be tapped');
    await tab.page.goto(origin + '/?from=share');
    await waitFor(tab.page, () => window.__game?.state === 'title');
    ok(!(await cardOpen(tab.page)) && (await visible(tab.page, '#title .t-play button')), 'the same tab opened from a Share link shows the title screen, to play');
    await tab.page.click('.t-play button');
    ok(await until(tab.page, () => window.__game.state === 'waiting'), 'and plays');
    await tab.ctx.close();

    // Where the page can't write the clipboard, the link shows in a box to copy by hand, above the two pictures.
    const noClip = await fresh(hash(PINK), { title: true, ...iPad,
      setup: `${iPad.setup ? `(${iPad.setup})();` : ''} Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => ({ writeText: () => Promise.reject(new Error('no')) }) })` });
    await waitFor(noClip.page, () => document.getElementById('charm').open);
    await noClip.page.click('#charm .c-copy');
    ok(await until(noClip.page, (link) => document.querySelector('#charm .c-byhand textarea').value === link
      && document.querySelector('#charm .c-byhand').getClientRects().length > 0 && document.querySelector('#charm .c-then').getClientRects().length > 0, charmLink(PINK)),
      'where copying fails, the link shows in a box to copy by hand, with the two pictures');
    await noClip.ctx.close();

  });
  job(async () => {
    // On Android a tapped link opens the installed app, so a tab means Snakes most likely isn't installed. The tab and
    // the app share storage, so the egg the tab saved is waiting in the app, which shows its card once.
    const android = { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36' };
    const droid = await fresh('v1/' + hash(PINK), { title: true, ...android });
    await waitFor(droid.page, () => document.getElementById('charm').open);
    ok((await visible(droid.page, '#charm .c-add')) && (await visible(droid.page, '#charm .c-wait')) && !(await visible(droid.page, '#charm .c-copy'))
      && !(await visible(droid.page, '#title')) && !(await visible(droid.page, '#charm .c-close')),
      'in Chrome on Android, the egg page leads with adding Snakes, and says the egg is waiting in the app');
    await droid.page.close(); // the tab goes; its storage stays with the browser
    const droidApp = await droid.ctx.newPage();
    await droidApp.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await droidApp.goto(origin + '/v1/');
    await waitFor(droidApp, () => window.__game?.state === 'title');
    ok(await until(droidApp, () => document.getElementById('charm').open && /friend sent you an egg/.test(document.querySelector('#charm h2').textContent)),
      'the app, sharing the tab\'s storage, shows the card for the egg the tab saved');
    await droidApp.click('#charm .c-keep');
    ok((await droidApp.evaluate(() => JSON.parse(localStorage.getItem('snakes.charms')).unseen)) === undefined && (await shelfEggs(droidApp)) === 1,
      'and after Add egg, it stands on the shelf, seen');
    await droidApp.reload();
    await waitFor(droidApp, () => window.__game?.state === 'title');
    await settle();
    ok(!(await cardOpen(droidApp)), 'so the next launch shows no card');
    await droid.ctx.close();

  });
  job(async () => {
    const laptop = await fresh(hash(PINK), { title: true });
    await waitFor(laptop.page, () => document.getElementById('charm').open);
    ok((await visible(laptop.page, '#charm .c-copy')) && !(await visible(laptop.page, '#charm .c-get-elsewhere')) && !(await visible(laptop.page, '#charm .c-add'))
      && !(await visible(laptop.page, '#charm .c-back')) && (await visible(laptop.page, '#charm .c-close')) && !(await visible(laptop.page, '#charm .c-keep')),
      'in a tab that can\'t add Snakes (a laptop), the card shows only Copy egg link and Close');
    await laptop.page.click('#charm .c-copy');
    ok(await until(laptop.page, () => document.getElementById('charm').classList.contains('copied')), 'Copy egg link on a laptop copies the link');
    ok(!(await visible(laptop.page, '#charm .c-copy')) && !(await visible(laptop.page, '#charm .c-then')) && (await visible(laptop.page, '#charm .c-get-elsewhere')),
      'and with no Snakes app to open there, no pictures: in the button\'s place, where to open the link to add Snakes');
    await laptop.page.setViewportSize({ width: 844, height: 390 }); // a phone on its side: the card is taller than that
    ok(await until(laptop.page, () => {
      const card = document.querySelector('#charm .t-card'), box = card.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight && card.scrollHeight > card.clientHeight && getComputedStyle(card).overflowY === 'auto';
    }), 'on a screen too short for it, the Charm card fits and scrolls, so its Close and its last steps can be reached');
    await laptop.page.setViewportSize({ width: W, height: H });
    await laptop.page.click('#charm .c-close');
    await laptop.page.click('.t-play button');
    ok(await until(laptop.page, () => window.__game.state === 'waiting'), 'and with no app to go to, Close closes it and the game plays');
    await laptop.ctx.close();

    const asApp = await fresh('preview/?as=app' + hash(PINK), { title: true });
    await waitFor(asApp.page, () => document.getElementById('charm').open);
    ok((await visible(asApp.page, '#charm .c-keep')) && !(await visible(asApp.page, '#charm .c-ways')), 'with ?as=app, a browser tab gets the Home Screen app\'s card, with only Add egg');
    await asApp.page.click('#charm .c-keep');
    ok((await shelfEggs(asApp.page)) === 1 && (await visible(asApp.page, '#t-paste button')) && (await kept(asApp.page)) === null,
      'and its shelf and Paste link, keeping nothing');
    await asApp.ctx.close();

    for (const aid of ['?round=1', '?screen=title']) {
      const t = await fresh(aid + hash(PINK), { title: true, app: true });
      await settle();
      ok((await kept(t.page)) === null && !(await cardOpen(t.page)), `a page opened with ${aid} keeps no Charm, and shows no card`);
      await t.ctx.close();
    }
    const pv = await fresh('preview/' + hash(PINK), { title: true, app: true });
    await waitFor(pv.page, () => document.getElementById('charm').open);
    await pv.page.click('#charm .c-keep');
    ok((await kept(pv.page)) === null && (await shelfEggs(pv.page)) === 1, 'a Preview Build receives the egg while it is open, but keeps nothing');
    await pv.ctx.close();

  });
  job(async () => {
    // Paste: the clipboard where the browser lets the page read it; otherwise the box.
    // Paste always shows in the Home Screen app, even with nothing on the shelf, since a tab's card sends every kid to it.
    const p = await fresh('', { title: true, app: true, permissions: ['clipboard-read', 'clipboard-write'] });
    ok((await visible(p.page, '#t-paste button')) && (await visible(p.page, '#t-paste .t-hint')) && !(await visible(p.page, '#title .t-shelf')),
      'with nothing on the shelf, there is no shelf: only the paste button, with its hint');
    // Each time Snakes comes to the front, Paste gives a wiggle, so a kid back from the tab sees it.
    // (The wiggle runs once, 0.9 s, on its class, which stays on the button until the next one.)
    const wiggled = () => document.querySelector('#t-paste button').classList.contains('wiggle');
    ok(await until(p.page, wiggled), 'Paste wiggles when Snakes opens');
    await p.page.evaluate(() => {
      document.querySelector('#t-paste button').classList.remove('wiggle');
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    ok(await until(p.page, () => document.querySelector('#t-paste button').getAnimations().some((a) => a.animationName === 'wiggle')),
      'and again when Snakes comes back to the front');
    // Where the title, Play, the slot and Share sit, top to bottom.
    const layout = () => p.page.evaluate(() => ['.t-head', '.t-play', '.t-slot', '.t-share'].map((q) => Math.round(document.querySelector(`#title ${q}`).getBoundingClientRect().top)).join());
    const before = await layout();
    await p.page.evaluate((t) => navigator.clipboard.writeText(t), `I sent you a Snake egg!\n${charmLink(BLUE)}\n\nSent from my iPad`);
    await p.page.click('#t-paste button');
    ok(await until(p.page, () => document.getElementById('charm').open), 'Paste reads a Charm link from the clipboard, even inside a whole message, and its egg arrives');
    await p.page.click('#charm .c-keep');
    ok(await until(p.page, () => document.querySelectorAll('#title .t-shelf .eggs .egg').length === 1) && (await layout()) === before,
      'the first egg on the shelf, and the hint going, move nothing else on the title screen');
    await p.page.evaluate(() => (navigator.clipboard.readText = () => Promise.reject(new DOMException('no', 'NotAllowedError'))));
    await p.page.click('#t-paste button');
    ok(await until(p.page, () => document.getElementById('pastebox').open), 'where the browser refuses, Paste opens a box to paste into');
    // Meanwhile another page (on Android, the tab beside the app) keeps an egg of its own.
    const other = { color: '7bd389', tag: 'o7h3r0' };
    await p.page.evaluate((e) => {
      const v = JSON.parse(localStorage.getItem('snakes.charms'));
      v.received.push(e);
      localStorage.setItem('snakes.charms', JSON.stringify(v));
    }, other);
    ok((await visible(p.page, '#pastebox .c-keep')) && (await visible(p.page, '#pastebox .c-close')), 'the box has Add egg and Close');
    await p.page.click('#pastebox .c-close');
    ok(!(await p.page.evaluate(() => document.getElementById('pastebox').open)), 'Close closes the box');
    await p.page.click('#t-paste button');
    await waitFor(p.page, () => document.getElementById('pastebox').open);
    await p.page.fill('#pastebox textarea', charmLink(PINK));
    await p.page.click('#pastebox .c-keep');
    await settle();
    ok(!(await cardOpen(p.page)) && !(await p.page.evaluate(() => document.getElementById('pastebox').open)),
      'Add egg there is the only yes: the box closes, and no card asks again');
    ok(JSON.stringify((await kept(p.page)).received.map((e) => e.tag)) === JSON.stringify([BLUE.tag, other.tag, PINK.tag]),
      'and is kept after an egg another page kept meanwhile, which stays');
    ok((await shelfEggs(p.page)) === 3, 'all three eggs are on the shelf');
    // An egg a tab kept already arrives silently, and the shelf shows it.
    const tabbed = { color: 'ff8c42', tag: 't4bb3d' };
    await p.page.evaluate((e) => {
      const v = JSON.parse(localStorage.getItem('snakes.charms'));
      v.received.push(e);
      localStorage.setItem('snakes.charms', JSON.stringify(v));
    }, tabbed);
    await p.page.click('#t-paste button');
    await waitFor(p.page, () => document.getElementById('pastebox').open);
    await p.page.fill('#pastebox textarea', charmLink(tabbed));
    await p.page.click('#pastebox .c-keep');
    ok(await until(p.page, () => document.querySelectorAll('#title .t-shelf .eggs .egg').length === 4) && !(await cardOpen(p.page)),
      'pasting an egg a tab kept already shows it on the shelf, with no card');
    await p.page.click('#t-paste button');
    await waitFor(p.page, () => document.getElementById('pastebox').open);
    await p.page.fill('#pastebox textarea', charmLink(PINK).replace(/c=.*/, 'c=xyz'));
    await p.page.click('#pastebox .c-keep');
    ok(/didn.t work/.test(await toast(p.page)), 'a Charm link pasted there that the game can\'t read shows the didn\'t-work line');
    await p.page.click('#t-paste button');
    await waitFor(p.page, () => document.getElementById('pastebox').open);
    await p.page.fill('#pastebox textarea', 'hello');
    await p.page.click('#pastebox .c-keep');
    ok(/No link to paste.*message/.test(await toast(p.page)), 'text with no Charm link says to go back to the message and tap it again');
    // A Charm link for a newer Snakes (here 1.hat.ff5d8f.k3x9q2, a kind this version doesn't know): the game looks for a
    // newer version, saying so until it gives up. This page has no newer version to find, so after NEWER_WAIT (10 s) it
    // says the link needs one; offline, straight away. (Finding one and switching to it: scripts/offline-check.mjs.)
    const newer = `${charmLink(PINK).split('#')[0]}#c=MS5oYXQuZmY1ZDhmLmszeDlxMg`;
    const pasteNewer = async () => {
      await p.page.click('#t-paste button');
      await waitFor(p.page, () => document.getElementById('pastebox').open);
      await p.page.fill('#pastebox textarea', newer);
      await p.page.click('#pastebox .c-keep');
    };
    await pasteNewer();
    ok(/Getting the newest Snakes/.test(await toast(p.page)), 'a Charm link for a newer Snakes: the game says it is getting the newest Snakes');
    await new Promise((r) => setTimeout(r, 4000)); // past when a short line fades
    ok(/Getting the newest Snakes/.test(await toast(p.page)), 'and keeps saying so while it looks');
    ok(await until(p.page, () => /needs a newer Snakes/.test(document.querySelector('#title .t-toast').textContent), null, 15) && !(await cardOpen(p.page)),
      'with no newer version found, it says the link needs a newer Snakes');
    await p.ctx.setOffline(true);
    await pasteNewer();
    ok(/needs a newer Snakes.*internet/.test(await toast(p.page)), 'offline, it says so straight away');
    await p.ctx.setOffline(false);
    await p.ctx.close();

  });
  job(async () => {
    // The Charm page forwards to the game, fragment and all; the marker counts once and leaves the address.
    const c = await onPages('game/charm/egg/?from=charm' + hash(PINK), { app: true });
    ok(await arrives(c.sent, 'charm-link-opened'), 'opening a Charm link counts charm-link-opened');
    ok((await c.page.evaluate(() => location.href)) === 'https://djspoons.github.io/snakes/game/' + hash(PINK), 'the Charm page forwards to the game, which takes the marker out and keeps the fragment');
    ok(await until(c.page, () => document.getElementById('charm').open), 'and the egg arrives');
    ok(c.sent.every((s) => !JSON.stringify(s).includes(hash(PINK).slice(3))), 'the fragment, which holds the egg, is never sent');
    await c.page.reload();
    await waitFor(c.page, () => window.__game?.state === 'title');
    await settle();
    ok(c.names().filter((n) => n === 'charm-link-opened').length === 1, 'so a reload does not count it again');
    await c.ctx.close();
  });

  // 22. The settings card (spec 8.12, issue 263): opens from the title screen like About, in a browser tab too. A tap checks a
  //     steering; Save, its only way out (or Escape), keeps it. The choice is stored, counted only when it changes, and
  //     steers the Snake. A Preview Build and a testing aid use a choice but never store it.
  job(async () => {
    const open = (page) => page.evaluate(() => document.getElementById('settings').open);
    const picked = (page) => page.evaluate(() => [...document.querySelectorAll('#settings .s-pick[aria-pressed="true"]')].map((b) => b.textContent.trim()).join());
    const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('snakes.settings')));
    const pick = (page, name) => page.getByRole('button', { name }).click();
    const save = (page) => page.click('#settings .c-keep');
    const visible = (page, sel) => page.evaluate((q) => document.querySelector(q)?.getClientRects().length > 0, sel);
    const { ctx, page, sent, names } = await onPages('game/');
    await page.click('#t-settings button');
    ok((await open(page)) && (await picked(page)) === 'Follow my finger', `Settings opens the card, with "Follow my finger" chosen (${await picked(page)})`);
    ok((await visible(page, '#settings .c-keep')) && !(await page.$('#settings .c-close')), 'its only button is Save');
    await pick(page, 'Joystick');
    ok((await open(page)) && (await picked(page)) === 'Joystick', 'a tap checks the joystick, and the card stays open');
    await settle();
    ok(!names().some((n) => n.startsWith('steering-')) && (await stored(page)) === null, 'but nothing counts or is stored until Save');
    await page.mouse.click(15, H / 2);
    ok(await open(page), 'a tap outside the card does nothing: only Save closes it');
    await save(page);
    ok(!(await open(page)) && (await state(page)) === 'title', 'Save closes the card');
    ok(await arrives(sent, 'steering-joystick'), 'and keeps the joystick, counting steering-joystick');
    ok((await stored(page))?.steering === 'joystick', `which is stored (${JSON.stringify(await stored(page))})`);
    await page.click('#t-settings button');
    await pick(page, 'Follow my finger');
    await page.keyboard.press('Escape');
    ok(!(await open(page)) && (await stored(page))?.steering === 'finger', 'Escape does what Save does');
    await page.click('#t-settings button');
    await pick(page, 'Joystick');
    await save(page);
    await page.click('#t-settings button');
    await save(page);
    await settle();
    ok(names().filter((n) => n === 'steering-joystick').length === 2 && (await picked(page)) === 'Joystick',
      'saving what was already chosen counts nothing');
    await page.reload();
    await waitFor(page, () => window.__game?.state === 'title');
    ok((await picked(page)) === 'Joystick', 'opened again, the game still has the joystick');
    await settle();
    ok(names().filter((n) => n.startsWith('steering-')).length === 3, 'and counts nothing more');

    // Right of the head, the finger moves left: toward the finger would be right.
    await pressPlay(page);
    ok(await page.evaluate(() => !document.getElementById('stick').hidden), 'the drawn hand pushes a joystick');
    await page.mouse.move(W * 0.85, H * 0.6);
    await page.mouse.down();
    await waitFor(page, playing);
    await page.mouse.move(W * 0.85 - 40, H * 0.6);
    ok(await turnsTo(page, -1), 'the Snake heads the way the finger moved, not toward it');
    await page.mouse.up();
    await ctx.close();

    for (const [what, p] of [['a Preview Build', await fresh('preview/', { title: true })], ['?as=app', await fresh('?as=app', { title: true })]]) {
      await p.page.click('#t-settings button');
      await pick(p.page, 'Joystick');
      await save(p.page);
      ok((await picked(p.page)) === 'Joystick' && (await stored(p.page)) === null, `${what} takes the choice but does not store it`);
      await p.ctx.close();
    }
  });

  // 24. Reduced motion (spec 8.2, issue 295): when the iPad asks for it, the drawn hand stops at one moment, still
  //     showing, and screens and cards come and go at once.
  job(async () => {
    const { ctx, page } = await fresh('', { reducedMotion: 'reduce' });
    const hand = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('hand'));
      return { state: cs.animationPlayState, opacity: Number(cs.opacity), shown: !document.getElementById('hand').hidden };
    });
    ok(hand.shown && hand.state === 'paused' && hand.opacity > 0.5, `reduced motion: the drawn hand stays still and shows (${hand.state}, ${hand.opacity})`);
    const dur = await page.evaluate(() => getComputedStyle(document.getElementById('title')).transitionDuration);
    ok(dur === '0s', `and the title screen comes and goes at once (${dur})`);
    await ctx.close();
    const moving = await fresh('');
    ok((await moving.page.evaluate(() => getComputedStyle(document.getElementById('hand')).animationPlayState)) === 'running', 'without it, the drawn hand moves');
    await moving.ctx.close();
  });

  // 25. The pause screen keeps the waiting head clear (spec 8.6, issue 310): the camera holds the head in the middle,
  //     so "Paused" and both buttons stay out of a 60px circle there, on a small phone and the iPad, each held either way,
  //     and in a square window. They stay inside the screen too.
  job(async () => {
    for (const [w, h] of [[375, 667], [667, 375], [568, 320], [H, W], [W, H], [400, 400], [600, 600]]) {
      const { ctx, page } = await fresh('', { viewport: { width: w, height: h } });
      await pauseButton(page);
      await sleep(500); // the pause screen's entrance
      const near = await page.evaluate(() => {
        const cx = innerWidth / 2, cy = innerHeight / 2;
        return ['#center .pausebig', '#center .resume', '#center .exit'].filter((q) => {
          const r = document.querySelector(q).getBoundingClientRect();
          const dx = Math.max(r.left - cx, 0, cx - r.right), dy = Math.max(r.top - cy, 0, cy - r.bottom);
          return Math.hypot(dx, dy) < 60;
        });
      });
      ok(!near.length, `paused at ${w}×${h}: "Paused" and its buttons stay clear of the head${near.length ? ` (${near.join(', ')} cover it)` : ''}`);
      const off = await page.evaluate(() => ['#center .pausebig', '#center .resume', '#center .exit'].filter((q) => {
        const r = document.querySelector(q).getBoundingClientRect();
        return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
      }));
      ok(!off.length, `paused at ${w}×${h}: "Paused" and its buttons are all on screen${off.length ? ` (${off.join(', ')} run off it)` : ''}`);
      await ctx.close();
    }
  });

  // 26. The top strip fits (spec 8.4, design.md "During a Round", issue 125): on the smallest phone, the Pixel and the
  //     iPad, each held either way, nothing in it runs past its ends, the Round, the Lives, the clock and ⏸ share one
  //     row, a regular Round's bar is at least 60px with the Goal number on its line, and a Special Round's "+N" stays
  //     in the row. Round 87 (timed) and Round 88 (a Swarm) have two-digit Rounds and Lives, and the Swarm has grown a
  //     three-digit "+N": the fullest the strip gets in a long Game.
  job(async () => {
    for (const [w, h] of [[375, 667], [667, 375], [410, 866], [866, 410], [H, W], [W, H]]) {
      for (const n of [87, 88]) {
        const { ctx, page } = await fresh(`?round=${n}&sim=good`, { viewport: { width: w, height: h } });
        await startRound(page, true);
        await page.evaluate(() => {
          if (window.__game.cur.special) window.__game.world.player.L += 125;
        });
        await sleep(800); // the "+N" catching up
        const r = await page.evaluate(() => {
          // Layout boxes within the strip, which leave out transforms: the badge's arrival and a pop scale things for
          // a moment, and on a slow runner they may still be running.
          const strip = document.getElementById('strip');
          const box = (id) => {
            const e = document.getElementById(id);
            if (e.hidden || !e.offsetWidth) return null;
            let left = 0, top = 0;
            for (let x = e; x && x !== strip; x = x.offsetParent) (left += x.offsetLeft), (top += x.offsetTop);
            return { left, top, right: left + e.offsetWidth, bottom: top + e.offsetHeight, width: e.offsetWidth };
          };
          const s = { left: 0, right: strip.offsetWidth };
          const mid = (b) => (b.top + b.bottom) / 2;
          const ids = ['badge', 'lives', 'bar', 'clock', 'pausebtn'].filter((id) => box(id));
          return {
            special: window.__game.cur.special,
            timed: !!box('clock'),
            lives: document.querySelector('#lives .n').textContent,
            out: ids.filter((id) => box(id).left < s.left - 0.5 || box(id).right > s.right + 0.5),
            offRow: ['lives', 'clock', 'pausebtn'].filter((id) => box(id) && Math.abs(mid(box(id)) - mid(box('badge'))) > 2),
            track: box('track')?.width ?? null,
            goalOff: box('track') ? Math.abs(mid(box('goal')) - mid(box('track'))) > 4 : false,
            grownOff: box('grown') ? Math.abs(mid(box('grown')) - mid(box('badge'))) > 2 : false,
          };
        });
        const what = `Round ${n} (${r.special ? 'a Swarm' : 'regular'}${r.timed ? ', timed' : ''}, ${r.lives} Lives) at ${w}×${h}`;
        ok(r.timed && r.lives.length === 2, `${what}: the case is as meant, timed with two-digit Lives`);
        ok(!r.out.length, `${what}: nothing runs past the strip's ends${r.out.length ? ` (${r.out.join(', ')} do)` : ''}`);
        ok(!r.offRow.length, `${what}: the Round, the Lives, the clock and ⏸ share one row${r.offRow.length ? ` (${r.offRow.join(', ')} don't)` : ''}`);
        if (r.special) ok(!r.grownOff, `${what}: the "+N" stays in the row`);
        else ok(r.track >= 60 && !r.goalOff, `${what}: the bar is ${Math.round(r.track)}px, at least 60, with the Goal number on its line`);
        await ctx.close();
      }
    }
  });

  // 27. Nothing in the top strip moves for the whole Round (design.md, issue 125): pausing turns ⏸ into ▶, which keeps
  //     playing, and once the Round is cleared ⏸'s place stays, empty.
  job(async () => {
    const { ctx, page } = await fresh('?round=9&sim=good', { viewport: { width: 410, height: 866 } });
    await startRound(page, true);
    const layout = () => page.evaluate(() =>
      ['badge', 'lives', 'bar', 'clock', 'pausebtn'].map((id) => {
        const e = document.getElementById(id);
        return `${id} ${e.offsetLeft},${e.offsetTop} ${e.offsetWidth}×${e.offsetHeight}`;
      }).join('; '));
    const button = () => page.evaluate(() => {
      const b = document.getElementById('pausebtn');
      return { label: b.getAttribute('aria-label'), seen: getComputedStyle(b).visibility === 'visible' };
    });
    const playing = await layout();
    await pauseButton(page);
    const b = await button();
    ok(b.seen && b.label === 'Keep playing', `paused, ⏸ is ▶, "Keep playing" (${b.label})`);
    ok((await layout()) === playing, 'paused, nothing in the strip moves');
    await page.click('#pausebtn');
    await waitFor(page, () => window.__game.state === 'playing');
    ok((await button()).label === 'Pause', '▶ keeps playing, and it turns back into ⏸');
    await endRound(page, 'clear');
    await waitFor(page, () => window.__game.state !== 'playing');
    ok(!(await button()).seen && (await layout()) === playing, 'once the Round is cleared, ⏸ goes but its place stays, so nothing moves');
    await ctx.close();
  });

  await runJobs();

  // 23. Making your own egg (spec 8.11, issue 165). In the Home Screen app, a Best of CHARM_UNLOCK_BEST shows the
  //     unlock ribbon under the Best, as wide as it, with Paste; below it there's no ribbon, and in a browser tab neither. The unlock
  //     card opens on a random color; closing before Keep keeps nothing; Pick again, a tap outside or Escape on "Keep
  //     this color?" goes back to the picker; Keep keeps the egg with a fresh tag, shows "Your egg!" (Close, a green
  //     Share), and puts it in its nest. Tapping it, or Share on the card, shares its
  //     Charm link (the published address) and counts charm-shared, or copies the link where there's no Share sheet.
  //     ?best=N unlocks it for trying, and like every testing aid keeps nothing.
  {
    const bestOf = (score) => `localStorage.setItem('snakes.bestScore', ${JSON.stringify(JSON.stringify({ format: 1, score, round: 8 }))})`;
    const visible = (page, sel) => page.evaluate((q) => document.querySelector(q)?.getClientRects().length > 0, sel);
    const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('snakes.charms')));
    const opened = (page) => page.evaluate(() => document.getElementById('unlock').open);
    const tapStrip = async (page, sel, t) => {
      const box = await page.locator(sel).boundingBox();
      await page.mouse.click(box.x + box.width * t, box.y + box.height / 2);
    };

    const below = await fresh('', { title: true, app: true, setup: bestOf(CHARM_UNLOCK_BEST - 1) });
    ok(!(await visible(below.page, '#title .t-shelf')) && !(await visible(below.page, '#title .t-unlock')) && (await visible(below.page, '#t-paste button')),
      `below a Best of ${CHARM_UNLOCK_BEST}, with no eggs, there's no shelf and no unlock ribbon, only Paste`);
    await below.ctx.close();
    const tab = await fresh('', { title: true, setup: bestOf(CHARM_UNLOCK_BEST) });
    ok(!(await visible(tab.page, '#title .t-shelf')) && !(await visible(tab.page, '#t-paste button')), 'a browser tab never offers the unlock');
    await tab.ctx.close();

    const shared = () => {
      window.__shared = [];
      navigator.share = async (data) => void window.__shared.push(data);
    };
    const app = await onPages('game/', { app: true, setup: `${bestOf(CHARM_UNLOCK_BEST)}; (${shared})()` });
    await waitFor(app.page, () => window.__game?.state === 'title');
    ok((await visible(app.page, '#title .t-unlock.sparkle')) && (await visible(app.page, '#t-paste button')),
      `a Best of ${CHARM_UNLOCK_BEST} shows the sparkling unlock ribbon under the Best, and Paste`);
    const widths = await app.page.evaluate(() => ['.t-slot .e-best', '.t-unlock'].map((q) => Math.round(document.querySelector(`#title ${q}`).getBoundingClientRect().width)));
    ok(widths[0] === widths[1] && !(await visible(app.page, '#title .t-shelf')), `the ribbon is as wide as the Best (${widths.join(' and ')}), and there's no shelf yet`);
    // The picker as it stands: its hue and lightness, and whether the egg, both knobs and Pick all agree with them.
    const picker = () => app.page.evaluate(() => {
      const card = document.getElementById('unlock');
      const hex = (el) => '#' + el.style.background.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      const [hk, lk] = card.querySelectorAll('.u-knob');
      return { hue: Number(card.querySelector('.u-hue').getAttribute('aria-valuenow')), light: Number(card.querySelector('.u-light').getAttribute('aria-valuenow')),
        knobs: [hex(hk), hex(lk)], egg: card.querySelector('.c-egg').innerHTML, pick: !card.querySelector('.u-pickbtn').disabled };
    });
    // The egg wears the lightness knob's color; for a whole-number hue (as it opens), both knobs are exactly pickedColor's.
    const agrees = (p) => p.egg.includes(p.knobs[1].slice(1)) && p.pick;
    const exact = (p) => p.knobs[0] === '#' + pickedColor(p.hue, 0.5) && p.knobs[1] === '#' + pickedColor(p.hue, p.light / 100);
    await app.page.evaluate(() => (Math.random = () => 0.5));
    await app.page.click('#title .t-unlock');
    const first = await picker();
    ok((await opened(app.page)) && first.hue === 180 && first.light === 50 && agrees(first) && exact(first),
      `it opens the unlock card on a random hue (${first.hue}) at middle lightness: the egg, the knobs and the strips all show it, and Pick is ready`);
    ok(!(await visible(app.page, '#title .t-unlock.sparkle')), 'and stops sparkling');
    await app.page.click('#unlock .u-pick .c-close');
    ok(!(await opened(app.page)) && (await kept(app.page)) === null && (await visible(app.page, '#title .t-unlock')), 'closing it before Keep keeps nothing, and the ribbon stays');
    await app.page.evaluate(() => (Math.random = () => 0.25));
    await app.page.click('#title .t-unlock');
    ok((await picker()).hue === 90, 'opened again, it starts on a fresh random hue');
    await tapStrip(app.page, '#unlock .u-hue', 0.55);
    await tapStrip(app.page, '#unlock .u-light', 0.4);
    const tapped = await picker();
    ok(tapped.hue !== 90 && agrees(tapped), `a tap on each slider changes the color, and the egg and knobs follow (hue ${tapped.hue}, light ${tapped.light})`);
    await app.page.click('#unlock .u-pickbtn');
    ok((await visible(app.page, '#unlock .u-keep')) && (await app.page.evaluate(() => document.querySelector('#unlock h2').textContent)) === 'Keep this color?', 'Pick asks "Keep this color?" (American spelling, as all Player-facing words)');
    // Each of the card's buttons has a picture and a word inside it (docs/design.md, Buttons); "Keep this color?" has no Close.
    const words = () => app.page.evaluate(() => [...document.querySelectorAll('#unlock .c-btn')].filter((b) => b.getClientRects().length)
      .map((b) => (b.querySelector('svg') ? '' : 'NO PICTURE ') + b.textContent.trim()).join(' | '));
    ok((await words()) === 'Pick again | Keep', `"Keep this color?" has ↻ Pick again and Keep, each with its picture, and no Close (${await words()})`);
    await app.page.click('#unlock .u-back');
    ok(await visible(app.page, '#unlock .u-hue'), 'Pick again goes back to the picker');
    ok((await words()) === 'Close | Pick', `the picker has Close and Pick, with its paintbrush (${await words()})`);
    await app.page.click('#unlock .u-pickbtn');
    await app.page.mouse.click(15, H / 2);
    ok((await opened(app.page)) && (await visible(app.page, '#unlock .u-hue')), 'a tap outside "Keep this color?" goes back a step, to the picker, and keeps nothing');
    await app.page.click('#unlock .u-pickbtn');
    await app.page.keyboard.press('Escape');
    ok((await opened(app.page)) && (await visible(app.page, '#unlock .u-hue')) && (await kept(app.page)) === null, 'and so does Escape');
    await app.page.click('#unlock .u-pickbtn');
    await app.page.click('#unlock .u-keep');
    const own = (await kept(app.page))?.own;
    ok(/^[0-9a-f]{6}$/.test(own?.color ?? '') && /^[a-z0-9]{6}$/.test(own?.tag ?? ''), `Keep keeps the egg, its color and a fresh tag (${JSON.stringify(own)})`);
    ok((await visible(app.page, '#unlock .u-share')) && /Your egg/.test(await app.page.evaluate(() => document.querySelector('#unlock h2').textContent)), 'and shows "Your egg!" with Share');
    ok((await words()) === 'Close | Share' && (await app.page.evaluate(() => document.querySelector('#unlock .u-share').classList.contains('go'))),
      `"Your egg!" has Close on the left and a green Share on the right (${await words()})`);
    await app.page.click('#unlock .u-share');
    ok(await until(app.page, (link) => window.__shared.some((d) => d.url === link), charmLink(own)), 'Share there shares its Charm link');
    ok(await arrives(app.sent, 'charm-shared'), 'and counts charm-shared');
    await app.page.click('#unlock .u-done .c-close');
    ok(!(await opened(app.page)) && !(await visible(app.page, '#title .t-unlock')) && (await visible(app.page, '#title .t-shelf .own .egg')),
      'after Close, the egg sits in its nest, and the ribbon is gone');
    await app.page.evaluate(() => (window.__shared = []));
    await app.page.click('#title .t-shelf .own');
    ok(await until(app.page, (link) => window.__shared.some((d) => d.url === link && /egg/.test(d.text)), charmLink(own)), 'tapping your own egg shares its Charm link');
    await app.page.reload();
    await waitFor(app.page, () => window.__game?.state === 'title');
    ok((await visible(app.page, '#title .t-shelf .own .egg')) && !(await visible(app.page, '#title .t-unlock')), 'the egg is still there after a reload');
    await app.ctx.close();

    const copy = await fresh('', { title: true, app: true, setup: `${bestOf(CHARM_UNLOCK_BEST)}; localStorage.setItem('snakes.charms', '{"format":1,"own":{"color":"4cc9f0","tag":"myegg1"},"received":[]}'); navigator.share = undefined`, permissions: ['clipboard-read', 'clipboard-write'] });
    await copy.page.click('#title .t-shelf .own');
    ok(await until(copy.page, async (link) => (await navigator.clipboard.readText()) === link, charmLink({ color: '4cc9f0', tag: 'myegg1' })) && /Link copied/.test(await copy.page.evaluate(() => document.querySelector('#title .t-toast').textContent)),
      'where there\'s no Share sheet, tapping your egg copies its link and says so');
    const over = await copy.page.evaluate(() => {
      const t = document.querySelector('#title .t-toast').getBoundingClientRect();
      const e = document.querySelector('#title .t-shelf .own .egg').getBoundingClientRect();
      return { left: t.left >= 0, aboveEgg: t.bottom <= e.top, pointsAtEgg: t.left + 28 >= e.left && t.left + 28 <= e.right };
    });
    ok(over.left && over.aboveEgg && over.pointsAtEgg, `"Link copied" sits just above your egg, pointing at it (${JSON.stringify(over)})`);
    await copy.ctx.close();

    const aid = await fresh('preview/?as=app&best=600', { title: true });
    ok(await visible(aid.page, '#title .t-unlock'), '?best=600 with ?as=app shows the unlock ribbon, for trying it');
    await aid.page.evaluate(() => (Math.random = () => 0)); // red, so the arrow keys have room to move it
    await aid.page.click('#title .t-unlock');
    const darkEnd = () => aid.page.evaluate(() => document.querySelector('#unlock .u-light').style.getPropertyValue('--dark'));
    const startDark = await darkEnd();
    await aid.page.focus('#unlock .u-hue');
    for (let k = 0; k < 25; k++) await aid.page.keyboard.press('ArrowRight');
    ok((await darkEnd()) !== startDark, `the arrow keys move the hue, and the darker-to-lighter strip's dark end follows it (${startDark} → ${await darkEnd()})`);
    await aid.page.click('#unlock .u-pickbtn');
    await aid.page.click('#unlock .u-keep');
    ok((await visible(aid.page, '#unlock .u-share')) && (await kept(aid.page)) === null && (await aid.page.evaluate(() => localStorage.getItem('snakes.bestScore'))) === null,
      'the egg made there is kept only while the page is open: nothing is saved');
    await aid.page.keyboard.press('Escape');
    ok(!(await opened(aid.page)) && (await visible(aid.page, '#title .t-shelf .own .egg')), 'Escape closes "Your egg!", as Close does, and the egg is in its nest');
    await aid.ctx.close();
  }

  ok(stray.length === 0, `no page served from localhost sends a Count${stray.length ? ': ' + stray.join(' ') : ''}`);

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (err) {
  console.log('FAIL', err.message);
  failed = true;
}
await Promise.all(browsers.map((b) => b.close()));
server.close();
console.log(failed ? 'Game check FAILED' : 'Game check passed');
process.exit(failed ? 1 : 0);
