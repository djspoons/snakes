// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// `npm run screens`: screenshots every screen of the ?screen= testing aid (src/app/screenshow.js) on the devices the
// game is mostly played on, an iPad Air and a Pixel phone (issue 252), in both orientations, in Chromium (Playwright, a dev dependency: `npx playwright install chromium` once), and writes
// them with a contact sheet, screens/index.html, to look through at a glance.
//   --only <name,name>    just these screens (names as in src/app/screenshow.js)
//   --devices <a,b>       just these devices (air, pixel)
//   --scale <n>           device pixel ratio of the screenshots (default 1)
//   --no-insets           leave out the Home Screen app's safe-area insets on the iPad (as in a Safari tab)
//   --out <dir>           where to write (default screens/)
//   --root <dir>          take the screens of the game in another checkout (with its own `npm ci`), the same way as
//                         this one's: the Preview workflow takes a pull request's base with it (scripts/screens-compare.mjs)
// Each shot is written as a PNG, and as a WebP (quality WEBP_QUALITY) for scripts/screens-compare.mjs to publish: the
// comparison reads the lossless PNGs, and the site shows pictures a sixth the size (issue 250).
// Each screen is taken on a fake clock (see below), so a run takes the same pictures every time.
// Chromium is not Safari, though the letters match (the game carries its own typeface, Nunito), and a few CSS details can differ. It is for layout:
// overlaps, clipping, wrapping, things too big or too small. Check anything close on a real iPad.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const here = new URL('..', import.meta.url).pathname;
const root = resolve(option('--root', here));
const out = resolve(here, option('--out', 'screens'));
const { SCREENS } = await import(pathToFileURL(join(root, 'src/app/screenshow.js')).href);
const scale = Number(option('--scale', '1'));
const insets = !args.includes('--no-insets');

// CSS points, portrait; landscape swaps them. `insets` is the Home Screen app's safe area: 24 top and 20 bottom on an
// iPad without a Home button. The Pixel 10 Pro's screen is about 410 × 914 CSS pixels; its installed app (Chrome,
// `display: standalone`) is drawn between the status bar and the gesture bar, about 24 each, so it gets 410 × 866 and
// no insets. That split is a guess to check on the phone.
const DEVICES = {
  air: { label: 'iPad Air (5th gen)', w: 820, h: 1180, insets: { top: 24, bottom: 20 } },
  pixel: { label: 'Pixel 10 Pro', w: 410, h: 866, insets: { top: 0, bottom: 0 } },
};
const WEBP_QUALITY = 0.85;
const deviceKeys = option('--devices', Object.keys(DEVICES).join(',')).split(',');
for (const d of deviceKeys) if (!DEVICES[d]) throw new Error(`unknown device ${d} (one of ${Object.keys(DEVICES).join(', ')})`);
const only = option('--only', null)?.split(',');
const screens = only ? SCREENS.filter((s) => only.includes(s.name)) : SCREENS;
if (!screens.length) throw new Error('no screens match --only');

// ---- build the game page (version 'dev': no service worker) and serve it
const site = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'snakes-screens-'));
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
// The game's typeface, at the path the page asks for (issue 311), so the screens show the letters every device shows.
// A --root from before it (the Preview's "before" pictures) has none, and its page doesn't ask for one.
if (existsSync(join(root, 'src/vendor/nunito/nunito.woff2'))) {
  mkdirSync(join(site, 'vendor/nunito'), { recursive: true });
  copyFileSync(join(root, 'src/vendor/nunito/nunito.woff2'), join(site, 'vendor/nunito/nunito.woff2'));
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

// ---- a browser per device and orientation, all at once
// Each view gets a browser of its own, not just a page: with no GPU, WebGL is drawn in software in the browser's one
// GPU process, and pages sharing a browser queue behind it (the CPU sat 40% busy, and a run took twice as long).
//
// Each shot is written as a PNG, and as a WebP (quality WEBP_QUALITY) for scripts/screens-compare.mjs to publish: the
// comparison reads the lossless PNGs, and the site shows pictures a sixth the size (issue 250).
// Each screen is taken on a fake clock, so a run takes the same pictures every time, without waiting:
// - Playwright's clock stands in for Date, performance.now, timers and requestAnimationFrame. Time stands still while
//   the page loads, then the screen's settle time is run through at once, frame by frame.
// - Frames come FRAME_RATE times a fake second; the game loses nothing at 10, since one frame's time step is capped at
//   MAX_FRAME (0.1 s). Only the last frame is drawn: drawing is done in software, and costs real time.
// - Math.random is a seeded generator (mulberry32, as src/logic/util.js), for the flames, sparks and confetti.
// - CSS animations and transitions run on the browser's own clock, which isn't faked, so they take no time: they end
//   as soon as they start, and those that loop show their start. The Round start's drawn hands keep their animations
//   until they are pinned at a set point of their loop (holdHands).
// - Every screen starts in a new context, from the same fake time, so `--only` takes the same pictures as a full run.
const FRAME_RATE = 10;
const START = new Date('2026-06-01T12:00:00Z').getTime();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const views = deviceKeys.flatMap((d) => [
  { d, o: 'portrait', w: DEVICES[d].w, h: DEVICES[d].h },
  { d, o: 'landscape', w: DEVICES[d].h, h: DEVICES[d].w },
]);

// Frames for requestAnimationFrame, one every `gap` ms of fake time, for every caller at once (PixiJS's ticker and the
// game's own). A fake timer, not Playwright's fake frames: those come every 16 ms, and each costs real time even when
// it draws nothing. A callback that throws is reported as on its own frame, without stopping the others.
function frameEvery(gap) {
  const due = new Map(); // id → callback, for the next frame
  let id = 0;
  let asked = false;
  const frame = () => {
    asked = false;
    const t = performance.now();
    const callbacks = [...due.values()];
    due.clear();
    for (const cb of callbacks) {
      try {
        cb(t);
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
    }
  };
  window.requestAnimationFrame = (cb) => {
    due.set(++id, cb);
    if (!asked) {
      asked = true;
      setTimeout(frame, gap);
    }
    return id;
  };
  window.cancelAnimationFrame = (n) => void due.delete(n);
}

// Lets the page skip drawing: while window.__skipDraw is set, WebGL's draw and clear calls do nothing. Everything else
// still runs, the game and PixiJS's own work included; only the drawing in software, the costly part, is left out.
function skippableDrawing() {
  window.__skipDraw = false;
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    for (const m of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer']) {
      const call = C.prototype[m];
      if (call) {
        C.prototype[m] = function (...args) {
          if (!window.__skipDraw) return call.apply(this, args);
        };
      }
    }
  }
}

function seedRandom(seed) {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// CSS animations and transitions take no time, except the Round start's drawn hands (see holdHands): they would run
// on the browser's own clock, which isn't faked.
function instantCss() {
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    const not = ':not(#hand, #hand *, #hand2, #hand2 *, #key, #key *)';
    style.textContent = `${not}, ${not}::before, ${not}::after {
      animation-duration: 0s !important; animation-delay: 0s !important;
      transition-duration: 0s !important; transition-delay: 0s !important; }`;
    document.head.append(style);
  });
}

function safeArea({ top, bottom }) {
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.setProperty('--sat', `${top}px`);
    document.documentElement.style.setProperty('--sab', `${bottom}px`);
  });
}

// The Round start's drawn hands loop (spec 8.5). They are pinned where they are `at` ms into their loop, where the
// steering hand is dragging and a second hand, or the Space key, is held down: each animation is read there, then
// canceled, and a style rule holds what it showed. Nothing is left moving on the browser's own clock, so a busy
// machine can't show the screenshot an earlier moment.
function holdHands(at) {
  const rules = [];
  for (const el of document.querySelectorAll('#hand, #hand2, #key')) {
    for (const a of el.getAnimations({ subtree: true })) {
      const { target, pseudoElement } = a.effect;
      const props = [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
        (p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p),
      );
      a.pause();
      a.currentTime = at;
      const style = getComputedStyle(target, pseudoElement);
      const css = (p) => p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      const values = props.map((p) => `${css(p)}: ${style.getPropertyValue(css(p))} !important;`).join(' ');
      rules.push(`#${target.id}${pseudoElement ?? ''} { animation: none !important; ${values} }`);
      a.cancel();
    }
  }
  const pin = document.createElement('style');
  pin.textContent = rules.join('\n');
  document.head.append(pin);
}

// The browser puts the last frame drawn on screen at one of its own real frames, and a busy machine can take a while:
// a screenshot taken before then shows the frame before it. Nothing moves once the fake clock stops, so two
// screenshots in a row that match show the last frame.
// Returns the screenshot, a PNG.
async function stableScreenshot(page, path) {
  const take = () => page.screenshot({ animations: 'disabled' });
  let shot = await take();
  for (let k = 0; k < 10; k++) {
    await page.waitForTimeout(50);
    const next = await take();
    if (next.equals(shot)) break;
    shot = next;
  }
  writeFileSync(path, shot);
  return shot;
}

// A PNG as a WebP, drawn by the browser on a page of its own (`encoder`, with no fake clock).
async function webp(encoder, png) {
  const base64 = await encoder.evaluate(
    async ([png, quality]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    },
    [png.toString('base64'), WEBP_QUALITY],
  );
  return Buffer.from(base64, 'base64');
}

const problems = [];
await Promise.all(
  views.map(async (v) => {
    const browser = await chromium.launch();
    const encoder = await (await browser.newContext()).newPage();
    for (const s of screens) {
      const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: scale, hasTouch: true, isMobile: false });
      await context.clock.install({ time: START });
      await context.clock.pauseAt(START + 1000);
      await context.addInitScript(frameEvery, 1000 / FRAME_RATE);
      await context.addInitScript(skippableDrawing);
      await context.addInitScript(seedRandom, 1);
      await context.addInitScript(instantCss);
      if (insets) await context.addInitScript(safeArea, DEVICES[v.d].insets);
      const page = await context.newPage();
      page.on('pageerror', (e) => problems.push(`${s.name} ${v.d} ${v.o}: ${e.message}`));
      await page.goto(`${origin}/?screen=${s.name}&bar=0`);
      await page.waitForFunction(() => window.__game?.state, null, { polling: 20 }); // not on frames: they're stopped
      // Every frame but the last is run without drawing: each redraws everything, so the last is all the screenshot needs.
      const frame = 1000 / FRAME_RATE;
      await page.evaluate(() => (window.__skipDraw = true));
      await context.clock.runFor(((s.settle ?? 0) + 0.8) * 1000 - frame);
      await page.evaluate(() => (window.__skipDraw = false));
      await context.clock.runFor(frame);
      await page.evaluate(holdHands, 1300); // of their 2.2 s loop
      const shot = await stableScreenshot(page, join(out, `${s.name}--${v.d}-${v.o}.png`));
      writeFileSync(join(out, `${s.name}--${v.d}-${v.o}.webp`), await webp(encoder, shot));
      await context.close();
    }
    await browser.close();
    console.log(`${DEVICES[v.d].label} ${v.o}: ${screens.length} screens`);
  }),
);
server.close();
rmSync(site, { recursive: true, force: true });

// ---- the contact sheet: one row per screen, portraits then landscapes
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rows = screens
  .map((s) => {
    const shots = views
      .map((v) => {
        const f = `${s.name}--${v.d}-${v.o}.png`;
        return `<figure><a href="${f}"><img src="${f}" loading="lazy" style="height:${v.h > v.w ? 300 : 225}px"></a><figcaption>${esc(DEVICES[v.d].label)} ${v.o}</figcaption></figure>`;
      })
      .join('');
    return `<section><h2>${esc(s.name)}</h2><p>${esc(s.about)} &middot; <code>?screen=${s.name}</code></p><div class="shots">${shots}</div></section>`;
  })
  .join('\n');
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Snakes screens</title>
<style>body{margin:0;padding:16px;background:#0b0e13;color:#e8edf2;font:15px system-ui,sans-serif}h1{margin:0 0 4px}
h2{margin:28px 0 2px;font-size:18px}p{margin:0 0 10px;color:#9aa6b2}.shots{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px}
figure{margin:0;flex:none}img{display:block;border:1px solid #2a3442;border-radius:6px}figcaption{font-size:12px;color:#9aa6b2;margin-top:4px}</style>
<h1>Snakes screens</h1><p>${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC &middot; Chromium, ${insets ? 'Home Screen safe-area insets' : 'no insets'}, scale ${scale}. Tap a shot for full size.</p>
${rows}
`,
);
// What was taken, for scripts/screens-compare.mjs: each screen, and each view's file name part and size.
writeFileSync(
  join(out, 'screens.json'),
  JSON.stringify({
    screens: screens.map((s) => ({ name: s.name, about: s.about })),
    shown: 'webp', // beside each PNG, a WebP of it to publish
    views: views.map((v) => ({ id: `${v.d}-${v.o}`, label: `${DEVICES[v.d].label} ${v.o}`, w: v.w, h: v.h })),
  }, null, 2),
);
console.log(`Wrote ${screens.length * views.length} screenshots and ${join(out, 'index.html')}`);
if (problems.length) {
  console.log('Page errors:\n' + problems.join('\n'));
  process.exitCode = 1;
}
