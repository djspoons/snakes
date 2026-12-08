// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// `node research/prototypes/title-screen/mock.mjs`: screenshots the title screen mock (issue #51) over the real
// game's Round 1 Arena, in every state, on three iPad sizes in both orientations, and writes a contact sheet,
// screens/title-mock/index.html (screens/ is not committed). It also writes screens/title-mock/standalone.html:
// one self-contained page, the mock over a picture of the Arena, to open on an iPad and tap through the states.
//   --scale <n>   device pixel ratio of the screenshots (default 2)
// A mock, not the game: overlay.js only places the elements, and Chromium isn't Safari (fonts differ).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { SYM } from '../../../src/app/symbols.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const scale = Number(args.includes('--scale') ? args[args.indexOf('--scale') + 1] : '2');
// fileURLToPath, not .pathname: a checkout path with a space or other escaped character must stay readable.
const here = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = join(root, 'screens/title-mock');
const overlay = readFileSync(join(here, 'overlay.js'), 'utf8');
const sym = { crown: SYM.crown, flag: SYM.flag };

const STATES = [
  ['app-best', 'Home Screen app, with a Best'],
  ['app-best-big', 'Home Screen app, with a long Best (widths)'],
  ['tab-empty', 'Safari tab: no Best, and the slot is empty (until #72)'],
  ['tab-install', 'Safari tab, later: a placeholder for the install card (#72) in the same slot'],
  ['about', 'The About card open'],
  ['link-copied', 'After Share where there is no Share sheet (a laptop): "Link copied"'],
];
const DEVICES = {
  mini: { label: 'iPad mini (8.3")', w: 744, h: 1133 },
  air: { label: 'iPad Air 11"', w: 820, h: 1180 },
  pro13: { label: 'iPad Pro 13"', w: 1032, h: 1376 },
};

// ---- the game page, as npm run screens builds and serves it
const site = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'snakes-title-'));
await build({
  entryPoints: [join(root, 'src/app/main.js')], bundle: true, format: 'esm', target: 'safari16',
  outfile: join(site, 'main.js'), define: { __VERSION__: JSON.stringify('dev') }, logLevel: 'warning',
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

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const views = Object.keys(DEVICES).flatMap((d) => [
  { d, o: 'portrait', w: DEVICES[d].w, h: DEVICES[d].h },
  { d, o: 'landscape', w: DEVICES[d].h, h: DEVICES[d].w },
]);
const problems = [];
const arena = {}; // the Air's bare Arena, for standalone.html
await Promise.all(
  views.map(async (v) => {
    const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: scale, hasTouch: true });
    // The Home Screen app's safe area, as npm run screens sets it.
    await context.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.setProperty('--sat', '24px');
        document.documentElement.style.setProperty('--sab', '20px');
      });
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${v.d} ${v.o}: ${e.message}`));
    await page.goto(`${origin}/?screen=start-round-1&bar=0`);
    await page.waitForFunction(() => window.__game?.state);
    await page.waitForTimeout(1500);
    // No Player's Snake and no pulsing ring on the title screen: they appear with Play. The mock just stops
    // drawing them (the renderer skips a Snake that isn't alive, and the ring with it).
    await page.evaluate(() => (window.__game.world.player.alive = false));
    await page.waitForTimeout(200);
    await page.addScriptTag({ content: overlay });
    if (v.d === 'air') {
      await page.evaluate(() => {
        for (const sel of ['#center', '#hand', '#strip', '#dim', '#version']) document.querySelector(sel).style.visibility = 'hidden';
      });
      arena[v.o] = (await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64');
      await page.evaluate(() => (document.querySelector('#version').style.visibility = ''));
    }
    for (const [state] of STATES) {
      await page.evaluate(([s, y]) => window.titleMock(s, y), [state, sym]);
      await page.waitForTimeout(100);
      await page.screenshot({ path: join(out, `${state}--${v.d}-${v.o}.png`) });
    }
    await context.close();
  }),
);
await browser.close();
server.close();
rmSync(site, { recursive: true, force: true });

// ---- the contact sheet
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rows = STATES.map(([state, about]) => {
  const shots = views
    .map((v) => {
      const f = `${state}--${v.d}-${v.o}.png`;
      return `<figure><a href="${f}"><img src="${f}" loading="lazy" style="height:${v.h > v.w ? 300 : 225}px"></a><figcaption>${esc(DEVICES[v.d].label)} ${v.o}</figcaption></figure>`;
    })
    .join('');
  return `<section><h2>${esc(state)}</h2><p>${esc(about)}</p><div class="shots">${shots}</div></section>`;
}).join('\n');
const sheetCss = `body{margin:0;padding:16px;background:#0b0e13;color:#e8edf2;font:15px system-ui,sans-serif}h1{margin:0 0 4px}
h2{margin:28px 0 2px;font-size:18px}p{margin:0 0 10px;color:#9aa6b2}.shots{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px}
figure{margin:0;flex:none}img{display:block;border:1px solid #2a3442;border-radius:6px}figcaption{font-size:12px;color:#9aa6b2;margin-top:4px}`;
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Title screen mock</title>
<style>${sheetCss}</style>
<h1>Title screen mock (#51)</h1><p>A mock over the real Round 1 Arena, dimmed. Chromium with the Home Screen app's safe-area insets, scale ${scale}. Tap a shot for full size.</p>
${rows}
`,
);

// ---- one page to open on an iPad: the mock over a picture of the Arena (the Air's), with a state picker
const gameCss = readFileSync(join(root, 'src/index.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
writeFileSync(
  join(out, 'standalone.html'),
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>Snakes title screen mock</title>
<style>${gameCss}
  #arena { position: fixed; inset: 0; background: #07090d center / cover no-repeat url(data:image/jpeg;base64,${arena.landscape}); }
  @media (orientation: portrait) { #arena { background-image: url(data:image/jpeg;base64,${arena.portrait}); } }
  #picker { position: fixed; z-index: 9; right: calc(var(--sar) + 10px); bottom: calc(var(--sab) + 10px); font: 600 13px system-ui, sans-serif;
    background: rgba(10,14,20,0.8); color: #e8edf2; border: 1px solid #2a3442; border-radius: 8px; padding: 6px; }
</style></head>
<body><div id="arena"></div><div id="version"></div>
<select id="picker">${STATES.map(([s, a]) => `<option value="${s}">${esc(a)}</option>`).join('')}</select>
<script>${overlay}
const sym = ${JSON.stringify(sym)};
const picker = document.getElementById('picker');
const show = (s) => { picker.value = s; window.titleMock(s, sym); };
picker.addEventListener('change', () => show(picker.value));
// Tapping the mock's buttons shows what each would lead to.
document.addEventListener('click', (e) => {
  if (e.target.closest('#t-about button')) show('about');
  else if (e.target.closest('.t-card .x') || e.target.id === 't-card-wrap') show('app-best');
  else if (e.target.closest('.t-share button')) show('link-copied');
});
show('app-best');
</script></body></html>
`,
);
console.log(`Wrote ${STATES.length * views.length} screenshots, ${join(out, 'index.html')} and standalone.html`);
if (problems.length) {
  console.log('Page errors:\n' + problems.join('\n'));
  process.exitCode = 1;
}
