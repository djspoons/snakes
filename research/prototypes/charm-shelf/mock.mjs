// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE, throwaway (issue 152). `node research/prototypes/charm-shelf/mock.mjs` opens the real game's title screen
// (with a Best, as in the Home Screen app) on an iPad Air in both orientations, keeps a picture of its Arena and its
// title screen markup, and writes screens/charm-shelf/standalone.html: one self-contained page to open on an iPad,
// with the eggs from overlay.js over it and a bar to switch placement (?variant=A|B|C), received eggs and own egg.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = join(root, 'screens/charm-shelf');
const overlay = readFileSync(join(here, 'overlay.js'), 'utf8');

const site = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'snakes-charm-'));
await build({
  entryPoints: [join(root, 'src/app/main.js')], bundle: true, format: 'esm', target: 'safari16',
  outfile: join(site, 'main.js'), define: { __VERSION__: JSON.stringify('dev') }, logLevel: 'warning',
});
copyFileSync(join(root, 'src/index.html'), join(site, 'index.html'));
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = createServer((req, res) => {
  const file = join(site, new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  try { res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(readFileSync(file)); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, 'localhost', r));
const origin = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
const arena = {};
let titleHtml = '';
for (const [o, w, h] of [['portrait', 820, 1180], ['landscape', 1180, 820]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
  await page.goto(`${origin}/?screen=title-best&bar=0`);
  await page.waitForFunction(() => window.__game?.state);
  await page.waitForTimeout(1500);
  titleHtml = await page.evaluate(() => document.getElementById('title').outerHTML);
  await page.evaluate(() => {
    for (const sel of ['#title', '#screenshow', '#version', '#center', '#hand', '#strip']) {
      const el = document.querySelector(sel); if (el) el.style.visibility = 'hidden';
    }
  });
  arena[o] = (await page.screenshot({ type: 'jpeg', quality: 75 })).toString('base64');
  await page.close();
}
await browser.close();
server.close();
rmSync(site, { recursive: true, force: true });

const gameCss = readFileSync(join(root, 'src/index.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'standalone.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>Prototype: Charms on the title screen</title>
<meta name="claude:search" content="A throwaway layout prototype of a kids' snake game title screen holding many collected snake eggs. Switch between three placements, a shelf along the bottom, a pile in the corner and eggs scattered on the arena, and change how many eggs a friend sent.">
<style>${gameCss}
  #arena { position: fixed; inset: 0; background: #07090d center / cover no-repeat url(data:image/jpeg;base64,${arena.landscape}); }
  @media (orientation: portrait) { #arena { background-image: url(data:image/jpeg;base64,${arena.portrait}); } }
  #bar { position: fixed; z-index: 9; right: 10px; bottom: 50%; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: center;
    background: #fff; color: #111; border-radius: 16px; padding: 6px 8px; box-shadow: 0 6px 24px rgba(0,0,0,.6); font: 600 14px system-ui, sans-serif; max-width: 92vw; }
  #bar button { border: 0; background: #111; color: #fff; min-width: 40px; height: 40px; border-radius: 20px; font: inherit; padding: 0 10px; cursor: pointer; }
  #bar button.on { background: #2a7cff; }
  #bar .lab { min-width: 150px; text-align: center; }
  #bar.min > :not(#hide) { display: none; }
</style></head>
<body><div id="arena"></div>
${titleHtml}
<div id="bar">
  <button id="prev">◀</button><span class="lab" id="lab"></span><button id="next">▶</button>
  <span>Friends' eggs:</span>${[0, 1, 5, 12, 30, 40].map((n) => `<button data-n="${n}">${n}</button>`).join('')}
  <button id="own">Own egg</button><button id="hide">◂▸</button>
</div>
<script>${overlay}
{
  const names = { A: 'A. Shelf at the bottom', B: 'B. Pile in the corner', C: 'C. Scattered on the Arena' };
  const keys = Object.keys(names);
  const q = new URLSearchParams(location.search);
  let v = keys.includes(q.get('variant')) ? q.get('variant') : 'A', n = 5, own = true;
  const draw = () => {
    window.charmMock({ variant: v, received: n, own });
    document.getElementById('lab').textContent = names[v];
    document.querySelectorAll('#bar [data-n]').forEach((b) => b.classList.toggle('on', +b.dataset.n === n));
    document.getElementById('own').classList.toggle('on', own);
  };
  const go = (s) => { v = keys[(keys.indexOf(v) + s + keys.length) % keys.length]; const u = new URL(location.href); u.searchParams.set('variant', v); history.replaceState(null, '', u); draw(); };
  document.getElementById('prev').onclick = () => go(-1);
  document.getElementById('next').onclick = () => go(1);
  document.querySelectorAll('#bar [data-n]').forEach((b) => (b.onclick = () => { n = +b.dataset.n; draw(); }));
  document.getElementById('own').onclick = () => { own = !own; draw(); };
  document.getElementById('hide').onclick = () => document.getElementById('bar').classList.toggle('min');
  addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); });
  addEventListener('resize', draw);
  draw();
}
</script></body></html>
`);
console.log('Wrote ' + join(out, 'standalone.html'));
