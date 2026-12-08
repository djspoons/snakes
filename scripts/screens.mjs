// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// `npm run screens`: screenshots every screen of the ?screen= testing aid (src/app/screenshow.js) on several
// iPad sizes, in both orientations, in Chromium (Playwright, a dev dependency: `npx playwright install chromium` once), and writes
// them with a contact sheet, screens/index.html, to look through at a glance.
//   --only <name,name>    just these screens (names as in src/app/screenshow.js)
//   --devices <a,b>       just these devices (mini, air, pro13)
//   --scale <n>           device pixel ratio of the screenshots (default 1)
//   --no-insets           leave out the Home Screen app's safe-area insets (as in a Safari tab)
//   --out <dir>           where to write (default screens/)
// Chromium is not Safari: fonts differ (no SF Pro Rounded) and so can a few CSS details. It is for layout:
// overlaps, clipping, wrapping, things too big or too small. Check anything close on a real iPad.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { build } from 'esbuild';
import { SCREENS } from '../src/app/screenshow.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const root = new URL('..', import.meta.url).pathname;
const out = join(root, option('--out', 'screens'));
const scale = Number(option('--scale', '1'));
const insets = !args.includes('--no-insets');

// CSS points, portrait. The Home Screen app's safe area on an iPad without a Home button: 24 top, 20 bottom.
const DEVICES = {
  mini: { label: 'iPad mini (8.3")', w: 744, h: 1133 },
  air: { label: 'iPad Air 11" / iPad (10th)', w: 820, h: 1180 },
  pro13: { label: 'iPad Pro 13"', w: 1032, h: 1376 },
};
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
  logLevel: 'warning',
});
copyFileSync(join(root, 'src/index.html'), join(site, 'index.html'));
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

// ---- one browser page per device and orientation, all at once
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const views = deviceKeys.flatMap((d) => [
  { d, o: 'portrait', w: DEVICES[d].w, h: DEVICES[d].h },
  { d, o: 'landscape', w: DEVICES[d].h, h: DEVICES[d].w },
]);
const problems = [];
await Promise.all(
  views.map(async (v) => {
    const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: scale, hasTouch: true, isMobile: false });
    if (insets) await context.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.setProperty('--sat', '24px');
        document.documentElement.style.setProperty('--sab', '20px');
      });
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${v.d} ${v.o}: ${e.message}`));
    for (const s of screens) {
      await page.goto(`${origin}/?screen=${s.name}&bar=0`);
      await page.waitForFunction(() => window.__game?.state);
      await page.waitForTimeout(((s.settle ?? 0) + 0.8) * 1000);
      // The Round start's drawn hands loop (spec 8.5): hold them where the steering hand is dragging and a second
      // hand, or the Space key, is held down, so each screenshot shows them whenever it was taken.
      await page.evaluate((at) => {
        for (const el of document.querySelectorAll('#hand, #hand2, #key')) {
          for (const a of el.getAnimations({ subtree: true })) {
            a.pause();
            a.currentTime = at;
          }
        }
      }, 1300); // of their 2.2 s loop
      await page.screenshot({ path: join(out, `${s.name}--${v.d}-${v.o}.png`) });
    }
    await context.close();
    console.log(`${DEVICES[v.d].label} ${v.o}: ${screens.length} screens`);
  }),
);
await browser.close();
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
console.log(`Wrote ${screens.length * views.length} screenshots and ${join(out, 'index.html')}`);
if (problems.length) {
  console.log('Page errors:\n' + problems.join('\n'));
  process.exitCode = 1;
}
