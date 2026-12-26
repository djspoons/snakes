// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Offline and update check (not a unit test): builds versions 1 and 2 into a temporary copy of the gh-pages
// layout, serves it like GitHub Pages under /snakes/, and drives Chromium (Playwright, a dev dependency;
// `npx playwright install chromium` once) through first launch, offline launch, a background update, a cold start,
// a rollback whose first download fails and that the end screen's Exit takes up, the launcher's start-up times
// reaching the page, a Charm link tapped offline, a Preview Build beside the game, without a service worker, what the launcher opens and overlapping update checks,
// where the page links the manifest, and the title screen taking a new version by itself, for a Charm link for a newer
// Snakes too (version 2 reads a Charm code format that version 1 doesn't).
//   node scripts/offline-check.mjs          uses the real game page (src/index.html) and src/app/main.js
//   node scripts/offline-check.mjs --stub   uses a tiny stand-in page that only calls src/app/versions.js
// Temporary files go under $TMPDIR. Spec: docs/spec/v1.md section 10 and section 15 items 7 and 8.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const stub = process.argv.includes('--stub');
const root = new URL('..', import.meta.url).pathname;
const tmp = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'snakes-offline-'));
const site = join(tmp, 'site'); // the gh-pages branch: <site>/snakes/game/...
const game = join(site, 'snakes', 'game');

// ---- build both versions (version 2 is published later)
const buildArgs = [];
if (stub) {
  const versions = JSON.stringify(join(root, 'src/app/versions.js'));
  mkdirSync(join(tmp, 'stub'));
  // The real page's first script, which sets the address back to the launcher's, so the stub's URLs resolve as the page's do.
  const toLauncher = readFileSync(join(root, 'src/index.html'), 'utf8').match(/<script id="to-launcher">[\s\S]*?<\/script>/)[0];
  writeFileSync(join(tmp, 'stub/index.html'),
    `<!doctype html><meta charset="utf-8">${toLauncher}<title>Snakes</title><p id="v"></p><p id="t"></p><script type="module" src="./main.js"></script>\n`);
  writeFileSync(join(tmp, 'stub/main.js'), `/* global __VERSION__ */
import { initVersions, onNextVersion, playNextVersion } from ${versions};
const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev';
initVersions(VERSION);
document.getElementById('v').textContent = 'v' + VERSION;
onNextVersion((n) => { document.getElementById('v').textContent = 'v' + VERSION + (n === null ? '' : ' • v' + n + ' is ready'); });
window.playNextVersion = playNextVersion;
let ticks = 0;
setInterval(() => { document.getElementById('t').textContent = ++ticks; }, 100);
`);
  buildArgs.push('--page', join(tmp, 'stub/index.html'), '--entry', join(tmp, 'stub/main.js'));
}
// Version 2 of the real page also reads Charm codes in format 2, which version 1 doesn't: it stands for a newer Snakes
// (spec 8.11). Its entry adds the format before the game's own code runs.
const newerArgs = [];
if (!stub) {
  mkdirSync(join(tmp, 'newer'));
  writeFileSync(join(tmp, 'newer/reads.js'), `import { READ_FORMATS } from ${JSON.stringify(join(root, 'src/logic/charms.js'))};\nREAD_FORMATS.add('2');\n`);
  writeFileSync(join(tmp, 'newer/main.js'), `import './reads.js';\nimport ${JSON.stringify(join(root, 'src/app/main.js'))};\n`);
  newerArgs.push('--entry', join(tmp, 'newer/main.js'));
}
for (const v of [1, 2]) {
  const r = spawnSync('node', ['scripts/build.mjs', String(v), '--out', join(tmp, `build${v}`), ...buildArgs, ...(v === 2 ? newerArgs : [])], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`build ${v} failed`);
}
mkdirSync(join(site, 'snakes'), { recursive: true });
cpSync(join(tmp, 'build1'), game, { recursive: true });

// ---- a static server like GitHub Pages (10-minute cache headers); `down` makes it drop every request
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let down = false;
const hits = {}; // path -> number of requests that reached the server
const server = createServer((req, res) => {
  if (down) return req.socket.destroy();
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  hits[path] = (hits[path] || 0) + 1;
  let file = join(site, path);
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    const body = readFileSync(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
writeFileSync(join(site, 'index.html'), '<!doctype html><title>another project</title>\n');
await new Promise((r) => server.listen(0, 'localhost', r));
const origin = `http://localhost:${server.address().port}`;
// Every launch is a shared link's, with a #fragment as well as a switch, so each switch of version is checked with
// both in the address (going to the address the page already has, fragment and all, would load nothing).
const launcher = `${origin}/snakes/game/?round=1#f=link`;
const kept = (page) => new URL(page.url()).search === '?round=1' && new URL(page.url()).hash === '#f=link';

// ---- the checks
let failed = false;
const ok = (cond, what) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
  if (!cond) failed = true;
};
const profile = join(tmp, 'profile');
const errors = [];
const open = async () => {
  const ctx = await chromium.launchPersistentContext(profile);
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  return ctx;
};
const cacheNames = (page) => page.evaluate(() => caches.keys());
const complete = (page, v) => page.evaluate((v) => caches.match(`/snakes/game/v${v}/.complete`, { cacheName: `snakes-game-v${v}` }).then(Boolean), v);
// Polls fn in the page (awaiting it, retrying across navigations) until it's truthy, for up to 20 seconds.
async function waitFor(page, fn, arg) {
  for (const end = Date.now() + 20000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    try {
      if (await page.evaluate(fn, arg)) return;
    } catch {}
  }
  throw new Error('timed out waiting for: ' + String(fn).slice(0, 100));
}
// The page's address is the launcher's (spec 10), so which version runs is what the page says it is.
const opened = (page, v) => waitFor(page, (v) => location.pathname === '/snakes/game/' && document.documentElement.dataset.version === String(v), v);
// Polls cond (on the server's side, such as what it was asked for) until it's true, for up to 20 seconds.
async function serverSees(cond) {
  for (const end = Date.now() + 20000; !cond(); await new Promise((r) => setTimeout(r, 100))) {
    if (Date.now() > end) throw new Error('timed out waiting for: ' + String(cond).slice(0, 100));
  }
}
// A check that is a state to reach: reports it once reached, and names it if waiting times out (which ends
// the run, since the steps after it start from that state).
async function reached(what, waiting) {
  try {
    await waiting;
  } catch (err) {
    throw new Error(`${what}: ${err.message}`);
  }
  ok(true, what);
}

try {
  let ctx = await open();
  let page = ctx.pages()[0] || (await ctx.newPage());

  // Another project on the same origin has a cache of its own.
  await page.goto(origin + '/');
  await page.evaluate(() => caches.open('another-project').then((c) => c.put('/thing', new Response('keep me'))));

  // 1. First online launch opens version 1, and the service worker downloads it. The address stays the
  //    launcher's, with the switch and the #fragment, so Add to Home Screen saves it (spec 10).
  await page.goto(launcher);
  await opened(page, 1);
  ok(kept(page), "first launch opens v1 at the launcher's address, keeping ?round=1 and the #fragment");
  await waitFor(page, () => caches.match('/snakes/game/v1/.complete', { cacheName: 'snakes-game-v1' }).then(Boolean));
  ok(await complete(page, 1), 'v1 is fully downloaded into snakes-game-v1');
  ok((await cacheNames(page)).includes('snakes-game-shell'), 'the launcher shell is cached');

  // 2. A cold start offline (the browser and the server), with the HTTP cache emptied so only the service
  //    worker can answer: the launcher still opens and runs version 1. The browser goes offline before
  //    anything starts, so navigator.onLine is false in the page and the service worker from the start.
  await (await ctx.newCDPSession(page)).send('Network.clearBrowserCache');
  await ctx.close();
  ctx = await open();
  down = true;
  await ctx.setOffline(true);
  page = ctx.pages()[0] || (await ctx.newPage());
  // Requests that tried the network and failed. iPadOS shows a "Turn off Airplane Mode" alert for those, so
  // offline the game makes none: everything comes from the service worker's caches (issue 26).
  const triedNetwork = [];
  const onFailed = (req) => triedNetwork.push(new URL(req.url()).pathname + (req.serviceWorker() ? '[sw]' : '[page]'));
  ctx.on('requestfailed', onFailed);
  await page.goto(launcher);
  await reached('offline launch opens and runs v1', (async () => {
    await opened(page, 1);
    if (stub) await waitFor(page, () => Number(document.getElementById('t').textContent) > 3);
  })());
  // A Charm link tapped offline: the service worker keeps the Charm page with the launcher, and it forwards there,
  // keeping the #fragment that holds the egg (spec 8.11).
  await page.goto(`${origin}/snakes/game/charm/egg/?from=charm#c=egg`);
  await reached('offline, a Charm link opens v1 through the Charm page, keeping the #fragment', (async () => {
    await opened(page, 1);
    await waitFor(page, () => location.hash === '#c=egg');
  })());
  await page.goto(launcher); // back to the address the steps below start from
  await opened(page, 1);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // returning to the app
  await new Promise((r) => setTimeout(r, 2000));
  ctx.off('requestfailed', onFailed);
  ok(triedNetwork.length === 0, `offline, nothing tries the network${triedNetwork.length ? ': ' + triedNetwork.join(', ') : ''}`);
  // Coming back online makes the page check (the 'online' event): let that check finish first, so the
  // next answer awaited below is the one to the check that step 3 asks for.
  const backOnline = page.evaluate(() => new Promise((r) => navigator.serviceWorker.addEventListener('message', r, { once: true })));
  await ctx.setOffline(false);
  down = false;
  await backOnline;

  // 3. Version 2 is published (folder first, latest.json last), but main.js goes missing on the way: the
  //    download fails, is thrown away, and v1 hears nothing. Returning to the app is what makes v1 check.
  // The version corner's text, or null while it's hidden (the real game page only).
  const corner = () => page.evaluate(() => {
    const el = document.getElementById('version');
    return el.hidden ? null : el.textContent;
  });
  const answered = () => page.evaluate(() => new Promise((r) => navigator.serviceWorker.addEventListener('message', r, { once: true })));
  const check = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  cpSync(join(tmp, 'build2/v2'), join(game, 'v2'), { recursive: true, filter: (f) => !f.endsWith('main.js') });
  writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 2 }) + '\n');
  await page.evaluate(() => { window.stillHere = true; });
  let answer = answered();
  await check();
  await answer;
  ok(hits['/snakes/game/v2/files.json'] > 0 && !(await cacheNames(page)).includes('snakes-game-v2') &&
    !(await page.evaluate(() => document.documentElement.dataset.nextVersion)),
    'a failed download of v2 is thrown away and not offered');

  //    With main.js in place, the next check downloads v2 in the background and onNextVersion fires, while
  //    v1 keeps running the same page.
  cpSync(join(tmp, 'build2/v2/main.js'), join(game, 'v2/main.js'));
  await check();
  await waitFor(page, () => document.documentElement.dataset.nextVersion === '2');
  ok(await complete(page, 2), 'v2 is fully downloaded into snakes-game-v2');
  ok(await page.evaluate(() => window.stillHere === true && document.documentElement.dataset.version === '1'), 'onNextVersion(2) fired while v1 kept running');
  ok(await complete(page, 1), 'v1 cache untouched while v1 runs');

  //    The update is withdrawn (latest.json back to 1) before v1 starts a new Game: v2 is deleted and the
  //    offer goes away. Published again, v2 is downloaded again and offered again.
  writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 1 }) + '\n');
  await check();
  await waitFor(page, () => !document.documentElement.dataset.nextVersion);
  ok(!(await cacheNames(page)).includes('snakes-game-v2'), 'a withdrawn update is deleted and no longer offered');
  if (!stub) ok((await corner()) === 'v1', 'the version corner drops a withdrawn update');
  writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 2 }) + '\n');
  await check();
  await waitFor(page, () => document.documentElement.dataset.nextVersion === '2');
  ok(await complete(page, 2), 'published again, v2 is downloaded and offered again');
  if (stub) {
    // A new Game goes to the launcher, which opens the downloaded v2.
    await page.evaluate(() => window.playNextVersion());
    await opened(page, 2);
    ok(kept(page), 'playNextVersion() opens v2 through the launcher, keeping ?round=1 and the #fragment');
  } else {
    // The version corner says so, but only at the start of a Game, while paused and on the end screen.
    ok((await corner()) === 'v1 (update to v2 available)', 'the version corner offers the update at the start of a Game');
    await page.mouse.click(300, 300); // the first touch starts the Round
    await waitFor(page, () => window.__game.state === 'playing');
    ok((await corner()) === null, 'the version corner is hidden while playing');
    // Exit (pause, then Exit on the card that asks) starts the new Game in v2.
    await page.click('#pausebtn');
    await waitFor(page, () => window.__game.state === 'paused');
    ok((await corner()) === 'v1 (update to v2 available)', 'the version corner shows while paused');
    await page.click('#center .exit');
    await page.click('#exit.ready .exit');
    await opened(page, 2);
    ok(kept(page), 'Exit opens v2 through the launcher, keeping ?round=1 and the #fragment');
  }

  // An abandoned partial download (no completion marker) is never opened and gets cleaned up.
  await page.evaluate(() => caches.open('snakes-game-v5').then((c) => c.put('/snakes/game/v5/main.js', new Response(''))));

  // 4. Cold start (the browser closes and starts again, still offline-capable): the launcher opens v2.
  await ctx.close();
  ctx = await open();
  page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(launcher);
  await reached('cold start opens v2', opened(page, 2));

  // 5. Once v2 runs, v1's cache and the partial are deleted; the other project's cache is left alone.
  await waitFor(page, () => caches.keys().then((k) => !k.includes('snakes-game-v1') && !k.includes('snakes-game-v5')));
  const names = await cacheNames(page);
  ok(!names.includes('snakes-game-v1') && !names.includes('snakes-game-v5'), 'v1 and the partial v5 are cleaned up once v2 runs');
  ok(names.includes('another-project'), 'the unrelated cache survives');
  ok(names.every((n) => n === 'another-project' || n.startsWith('snakes-game-')), `only snakes-game- caches were made (${names.join(', ')})`);
  const latestCached = await page.evaluate(() => caches.match('/snakes/game/latest.json', { ignoreSearch: true }).then(Boolean));
  ok(!latestCached, 'latest.json is never cached');

  // 6. A rollback: latest.json goes back to v1 while v2 runs, but v1's main.js can't be fetched. The failed
  //    download is thrown away, and v2 stays fully downloaded until v1 is.
  const v1main = join(game, 'v1/main.js');
  const hide = () => renameSync(v1main, v1main + '.hidden');
  const unhide = () => renameSync(v1main + '.hidden', v1main);
  hide();
  writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 1 }) + '\n');
  const v1tries = hits['/snakes/game/v1/files.json'] || 0;
  answer = answered();
  await check();
  await answer;
  ok(hits['/snakes/game/v1/files.json'] > v1tries && !(await cacheNames(page)).includes('snakes-game-v1'),
    'a failed rollback download of v1 is thrown away');
  ok(await complete(page, 2), 'v2 stays fully downloaded while the rollback has failed');

  // 7. A cold start offline still has a version to open: v2.
  await (await ctx.newCDPSession(page)).send('Network.clearBrowserCache');
  await ctx.close();
  ctx = await open();
  down = true;
  await ctx.setOffline(true);
  page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(launcher);
  await reached('offline after a failed rollback, a cold start opens v2', opened(page, 2));

  // 8. Back online with v1's files in place, the next check retries the rollback: v1 is downloaded, and
  //    only then does v2 stop counting (its files stay while it runs).
  unhide();
  await ctx.setOffline(false);
  down = false;
  await check();
  await reached('a retried rollback downloads v1, then v2 stops counting as downloaded', (async () => {
    await waitFor(page, () => caches.match('/snakes/game/v1/.complete', { cacheName: 'snakes-game-v1' }).then(Boolean));
    await waitFor(page, () => caches.match('/snakes/game/v2/.complete', { cacheName: 'snakes-game-v2' }).then((m) => !m));
  })());
  ok((await cacheNames(page)).includes('snakes-game-v2'), "v2's files stay while v2 runs");

  //    A later check from the v2 page keeps v1, though v1 is older than the version running: nothing
  //    is downloaded again, so v1 survives even a check that couldn't fetch it.
  hide();
  answer = answered();
  await check();
  await answer;
  unhide();
  ok(await complete(page, 1), 'a later check from the v2 page keeps v1');

  //    The v2 page offers v1, and a new Game switches to it, but not mid-Game.
  await waitFor(page, () => document.documentElement.dataset.nextVersion === '1');
  if (stub) {
    await page.evaluate(() => window.playNextVersion());
    await reached('after the rollback, playNextVersion() opens v1 through the launcher', opened(page, 1));
  } else {
    ok((await corner()) === 'v2 (update to v1 available)', 'the version corner offers the rollback');
    await page.mouse.click(300, 300);
    await waitFor(page, () => window.__game.state === 'playing');
    answer = answered();
    await check();
    await answer; // the service worker's answer, with v1 still the version a new Game would open
    const where = await page.evaluate(() => 'v' + document.documentElement.dataset.version).catch(() => 'another page (it navigated)');
    ok(where === 'v2', `the rollback waits for a new Game${where === 'v2' ? '' : ': it is on ' + where}`);
    // The Game ends (set up by reaching in, as scripts/game-check.mjs does: no Lives left, then a death): the end
    // screen checks again, offers the rollback, and Exit starts the new Game in v1. (The update above went
    // through Exit while paused.)
    const asked = hits['/snakes/game/latest.json'] || 0;
    await page.evaluate(() => {
      window.__game.game.lives = 0;
      window.__game.world.player.alive = false;
    });
    await waitFor(page, () => window.__game.state === 'over');
    await reached('the end screen checks for a new version', serverSees(() => hits['/snakes/game/latest.json'] > asked));
    ok((await corner()) === 'v2 (update to v1 available)', 'the version corner shows on the end screen');
    await page.click('#end .pbtn.ready');
    await reached('after the rollback, Exit opens v1 through the launcher', opened(page, 1));
  }

  // 9. A cold start opens v1, and once it runs v2's leftover files are deleted.
  await ctx.close();
  ctx = await open();
  page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(launcher);
  await reached('after the rollback, a cold start opens v1', opened(page, 1));
  await reached("v2's files are cleaned up once v1 runs", waitFor(page, () => caches.keys().then((k) => !k.includes('snakes-game-v2'))));

  // 9b. Diagnostics mode's start-up times (spec 14, issue 108): the game page lists the launcher's steps, then its
  //     own, counted from the launcher's opening. The stub page shows none.
  if (!stub) {
    await page.evaluate(() => localStorage.setItem('snakes.diagnostics', '1'));
    await page.goto(launcher);
    await reached('Diagnostics mode shows the start-up times', waitFor(page, () => document.getElementById('diag-startup')?.textContent.includes('first frame drawn')));
    const lines = (await page.evaluate(() => document.getElementById('diag-startup').textContent)).split('\n');
    const launcherAt = lines.indexOf('Launcher');
    const pageAt = lines.indexOf('Page');
    const at = (what, from) => lines.findIndex((l, i) => i > from && l.endsWith(what));
    ok(!lines.includes('(no launcher: from the page opening)') && launcherAt > 0 && pageAt > launcherAt, 'the start-up times count from the launcher');
    ok(at('script runs', launcherAt) > launcherAt && at('v1 is downloaded', launcherAt) > at('script runs', launcherAt) &&
      at('opens v1', launcherAt) > at('v1 is downloaded', launcherAt) && at('opens v1', launcherAt) < pageAt &&
      at('first frame drawn', pageAt) > at('opened', pageAt), "they list the launcher's steps, then the page's, in order");
    await page.evaluate(() => localStorage.removeItem('snakes.diagnostics'));
  }

  // 10. A Preview Build (spec 14) on the same origin, while the game runs v1: preview/pr7/ holds the launcher,
  //     latest.json and its own v1/, and no service worker (scripts/build.mjs --preview). Its launcher opens its own
  //     v1, though the game's v1 is downloaded too, and the game's caches are left as they were. Its next push, v2,
  //     is offered from latest.json, and a new Game opens it.
  {
    const preview = join(site, 'snakes', 'preview', 'pr7');
    for (const v of [1, 2]) {
      const r = spawnSync('node', ['scripts/build.mjs', String(v), '--preview', '7', '--out', join(tmp, `preview${v}`), ...buildArgs], { cwd: root, stdio: 'inherit' });
      if (r.status !== 0) throw new Error(`Preview Build ${v} failed`);
    }
    cpSync(join(tmp, 'preview1'), preview, { recursive: true });
    // In the game's tab, as on the iPad: caches belong to the origin, so this page sees the game's caches too.
    const before = (await cacheNames(page)).sort().join(', ');
    const inPreview = (v) => waitFor(page, (v) => location.pathname === '/snakes/preview/pr7/' && document.documentElement.dataset.version === String(v), v)
      .catch(async (err) => {
        const where = await page.evaluate(() => `${location.pathname}, state ${window.__game?.state}`).catch(() => 'navigating');
        throw new Error(`${err.message} (on ${where})`);
      });
    await page.goto(`${origin}/snakes/preview/pr7/?round=1`); // past the title screen, which would take the next push by itself (step 13)
    await reached("a Preview Build's launcher opens its own v1", inPreview(1));
    ok(!(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(Boolean))), 'no service worker serves the Preview Build');
    ok((await cacheNames(page)).sort().join(', ') === before && (await complete(page, 1)), `the game's caches are left as they were (${before})`);
    cpSync(join(tmp, 'preview2/v2'), join(preview, 'v2'), { recursive: true });
    writeFileSync(join(preview, 'latest.json'), JSON.stringify({ version: 2 }) + '\n');
    await check();
    await reached("the Preview Build's next push is offered", waitFor(page, () => document.documentElement.dataset.nextVersion === '2'));
    //     The game's service worker tells every page on the origin about the game's versions, the Preview Build's
    //     included. The Preview Build ignores it: here the game's newest is v1, the version the Preview Build runs,
    //     which would withdraw the offer.
    await page.evaluate(async () => {
      const heard = new Promise((r) => navigator.serviceWorker.addEventListener('message', r, { once: true }));
      (await navigator.serviceWorker.getRegistration('/snakes/game/')).active.postMessage({ type: 'snakes-check' });
      await heard;
    });
    ok((await page.evaluate(() => document.documentElement.dataset.nextVersion)) === '2', "the game's service worker doesn't change what the Preview Build offers");
    if (stub) {
      await page.evaluate(() => window.playNextVersion());
    } else {
      const text = await corner();
      ok(text === 'PR 7 v1 (update to v2 available)', `the version corner names the pull request and offers its next push (${text})`);
      await page.mouse.click(300, 300);
      await waitFor(page, () => window.__game.state === 'playing');
      await page.click('#pausebtn');
      await waitFor(page, () => window.__game.state === 'paused');
      await page.click('#center .exit');
      await page.click('#exit.ready .exit');
    }
    await reached('a new Game opens the next push through the Preview Build\'s launcher', inPreview(2));
    ok((await cacheNames(page)).sort().join(', ') === before, "the game's caches are still as they were");
  }

  await ctx.close();

  // 11. Without a service worker (Lockdown Mode), the page asks latest.json itself. Two checks overlap and
  //     the earlier one is answered last: its stale answer (v2) must not undo the later one (v1, no offer).
  {
    const browser = await chromium.launch();
    const bare = await browser.newContext({ serviceWorkers: 'block' });
    // The launcher opens the version latest.json names (v2 here, while v1 is the newest anyone downloaded). On
    // a page of its own, closed before the next one, so its v2 page's check can't be counted below.
    writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 2 }) + '\n');
    const lp = await bare.newPage();
    lp.on('pageerror', (e) => errors.push(e.message));
    await lp.goto(launcher);
    await reached('without a service worker, the launcher opens the version latest.json names', opened(lp, 2));
    await lp.close();
    writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 1 }) + '\n');
    const p = await bare.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    const asked = [];
    let secondAnswered;
    const second = new Promise((r) => (secondAnswered = r));
    await p.route('**/snakes/game/latest.json', async (route) => {
      const n = asked.push(route);
      if (n === 1) await second; // held until the later check has its answer
      const version = n === 2 ? 1 : 2;
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version }) });
      if (n === 2) secondAnswered();
    });
    await p.goto(`${origin}/snakes/game/v1/?round=1`); // its first check is held
    await waitFor(p, (v) => document.documentElement.dataset.version === v, '1');
    for (const end = Date.now() + 10000; asked.length < 1; await new Promise((r) => setTimeout(r, 50))) {
      if (Date.now() > end) throw new Error('without a service worker, the page never asked latest.json');
    }
    await p.evaluate(() => dispatchEvent(new Event('online'))); // a second check
    await second;
    await new Promise((r) => setTimeout(r, 1000));
    ok(asked.length === 2, 'without a service worker, the page asks latest.json at each check');
    ok((await p.evaluate(() => document.documentElement.dataset.nextVersion)) === undefined, 'a late answer to an earlier check offers nothing');
    await p.evaluate(() => dispatchEvent(new Event('online'))); // a third check, answered v2 at once
    await reached('and the next check, answered v2, offers v2', waitFor(p, () => document.documentElement.dataset.nextVersion === '2'));
    await browser.close();
  }

  // 12. Where the browser installs from a manifest (Chromium), a version's page links the launcher's, whose start_url is
  //     the launcher, so the installed app gets every update; a browser with no BeforeInstallPromptEvent, like every
  //     browser on the iPad, gets none, nor does a Preview Build (spec 10). What counts is the manifest Chromium itself
  //     finds for the page.
  {
    const browser = await chromium.launch();
    const manifestOf = async (url, setup) => {
      const c = await browser.newContext({ serviceWorkers: 'block' });
      if (setup) await c.addInitScript(setup);
      const p = await c.newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(url);
      await waitFor(p, () => document.documentElement.dataset.version === '1');
      const cdp = await c.newCDPSession(p);
      const found = await cdp.send('Page.getAppManifest');
      await c.close();
      return found;
    };
    const app = await manifestOf(launcher);
    const startUrl = app.url && new URL(JSON.parse(app.data).start_url, app.url).href;
    ok(app.url === `${origin}/snakes/game/manifest.webmanifest` && app.errors.length === 0,
      `in Chromium, the page links the launcher's manifest (${app.url || 'none'})`);
    ok(startUrl === `${origin}/snakes/game/`, `and its start_url is the launcher (${startUrl})`);
    const ipad = await manifestOf(launcher, () => delete window.BeforeInstallPromptEvent);
    ok(!ipad.url, `with no BeforeInstallPromptEvent, as on the iPad, the page links no manifest (${ipad.url || 'none'})`);
    const pr = await manifestOf(`${origin}/snakes/preview/pr7/v1/`);
    ok(!pr.url, `a Preview Build links no manifest (${pr.url || 'none'})`);
    await browser.close();
  }

  // 13. The title screen (no testing aid that skips it; ?as=app, so an egg arrives with its card) takes a new version by
  //     itself, but not while a card covers it (spec 10). v1 runs, and v2 is published without v1 knowing. A Charm link
  //     for a newer Snakes is pasted (an egg in format 2, which only v2 reads): v1 looks for a newer version, finds v2,
  //     and switches to it with the link, so the egg arrives there (spec 8.11). Then a rollback is ready while that egg's
  //     card is open: it waits for Add egg, and v1 doesn't receive the egg again.
  if (!stub) {
    writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 1 }) + '\n');
    ctx = await open();
    page = ctx.pages()[0] || (await ctx.newPage());
    const titled = `${origin}/snakes/game/?as=app#f=link`;
    const onTitle = (v) => waitFor(page, (v) => document.documentElement.dataset.version === String(v) && window.__game?.state === 'title', v);
    await page.goto(titled);
    await reached('with no testing aid, v1 opens on its title screen', onTitle(1));
    await new Promise((r) => setTimeout(r, 1500)); // its first check is answered: nothing new
    writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 2 }) + '\n');
    const code = Buffer.from('2.egg.ff5d8f.k3x9q2').toString('base64url');
    await page.evaluate(() => (navigator.clipboard.readText = () => Promise.reject(new Error('no')))); // Paste opens its box
    await page.click('#t-paste button');
    await waitFor(page, () => document.getElementById('pastebox').open);
    await page.fill('#pastebox textarea', `Look! ${origin}/snakes/game/charm/egg/?from=charm#c=${code}`);
    await page.click('#pastebox .c-keep');
    ok(/Getting the newest Snakes/.test(await page.evaluate(() => document.querySelector('#title .t-toast').textContent).catch(() => '')),
      'a pasted Charm link for a newer Snakes: v1 says it is getting the newest Snakes');
    await reached('v1 finds v2 and switches to it, still on the title screen', onTitle(2));
    ok(new URL(page.url()).search === '?as=app' && new URL(page.url()).hash === `#c=${code}`, 'taking the link in its address, and keeping ?as=app');
    await reached('and the egg arrives in v2 with its card', waitFor(page, () => document.getElementById('charm').open));
    writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 1 }) + '\n');
    await check();
    await waitFor(page, () => document.documentElement.dataset.nextVersion === '1');
    await new Promise((r) => setTimeout(r, 1500));
    ok(await page.evaluate(() => document.documentElement.dataset.version === '2' && document.getElementById('charm').open),
      'with v1 ready, the title screen waits while the egg\'s card is open');
    await page.click('#charm .c-keep');
    await reached('after Add egg, the title screen takes v1 by itself', onTitle(1));
    await new Promise((r) => setTimeout(r, 1500));
    ok(await page.evaluate(() => !document.querySelector('dialog[open]') && document.querySelector('#title .t-toast').hidden),
      'and v1 leaves the Charm in its address alone: no card, no line');
    // The same link opened in v1, with no newer version to find: after the wait, v1 says it needs a newer Snakes. When
    // v2 comes later, the title screen takes it, and the egg arrives there (v1 never received it).
    await page.goto(`${origin}/snakes/game/charm/egg/?as=app#c=${code}`);
    await onTitle(1);
    await reached('a Charm link for a newer Snakes, with none to find: v1 says so after the wait',
      waitFor(page, () => /needs a newer Snakes/.test(document.querySelector('#title .t-toast').textContent)));
    writeFileSync(join(game, 'latest.json'), JSON.stringify({ version: 2 }) + '\n');
    await check();
    await reached('v2 published later: the title screen takes it', onTitle(2));
    await reached('and the egg arrives there', waitFor(page, () => document.getElementById('charm').open));
    // ?update=none (spec 14): v1 opened directly stays v1 on its title screen, though v2 is ready.
    await page.goto(`${origin}/snakes/game/v1/?update=none`);
    await onTitle(1);
    await waitFor(page, () => document.documentElement.dataset.nextVersion === '2');
    await new Promise((r) => setTimeout(r, 1500));
    ok(await page.evaluate(() => document.documentElement.dataset.version === '1' && window.__game.state === 'title'),
      'with ?update=none, v1 opened directly stays on its title screen though v2 is ready');
    await ctx.close();
  }

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (err) {
  console.log('FAIL', err.message);
  failed = true;
}
server.close();
console.log(failed ? 'Offline check FAILED' : 'Offline check passed');
process.exit(failed ? 1 : 0);
