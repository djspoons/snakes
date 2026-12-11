// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// PROTOTYPE (throwaway, issue 165): three looks for the "You've unlocked an egg!" box under the Best on the title screen.
// node research/prototypes/charm-unlock-box/mock.mjs <outdir>
// The owner chose C, the ribbon, as wide as the Best (2026-12-11); the game draws it in src/app/screens.js.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, mkdtempSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { build } from 'esbuild';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../../..', import.meta.url).pathname;
const out = process.argv[2] || '/tmp/unlock-box';
mkdirSync(out, { recursive: true });
const site = mkdtempSync(join(tmpdir(), 'ub-'));
await build({ entryPoints: [join(root, 'src/app/main.js')], bundle: true, format: 'esm', target: 'safari16',
  outfile: join(site, 'main.js'), define: { __VERSION__: '"dev"' }, logLevel: 'warning' });
copyFileSync(join(root, 'src/index.html'), join(site, 'index.html'));
const server = createServer((req, res) => {
  const f = join(site, new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  try { res.writeHead(200, { 'Content-Type': extname(f) === '.js' ? 'text/javascript' : 'text/html' }).end(readFileSync(f)); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, 'localhost', r));
const origin = `http://localhost:${server.address().port}`;

const CSS = `
.ub { display: flex; align-items: center; gap: 14px; margin-top: min(4.5vmin, 34px); position: relative; cursor: pointer;
  font-family: inherit; text-shadow: none; }
.ub .eg { width: 46px; height: 56px; flex: none; }
.ub .eg svg { width: 100%; height: 100%; }
.ub .t1 { font-size: 22px; font-weight: 800; line-height: 1.1; }
.ub .t2 { font-size: 17px; font-weight: 700; margin-top: 3px; }
.ub .sp { position: absolute; color: #ffe08a; font-size: 20px; animation: none; }
/* A: a gold ticket, dashed edge, the call as a link with an arrow */
.ub.A { padding: 12px 22px 12px 14px; border: 2.5px dashed #ffd23f; border-radius: 16px; background: rgba(255,210,63,0.12); color: #fff4cc; }
.ub.A .t2 { color: #ffd23f; text-decoration: underline; text-underline-offset: 4px; }
/* B: a light card, like a note pinned up, tilted a touch */
.ub.B { padding: 12px 20px 12px 12px; background: #fff8e6; color: #2a2210; border-radius: 6px; transform: rotate(-2deg);
  box-shadow: 0 0 0 3px #ffd23f, 0 0 24px 6px rgba(255,210,63,0.45); }
.ub.B .t2 { color: #b86e00; }
.ub.B::before { content: ''; position: absolute; top: -9px; left: 50%; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; background: #e2504c; box-shadow: 0 2px 2px rgba(0,0,0,0.4); }
/* C: a ribbon banner with notched ends, the call on a chip */
.ub.C { padding: 10px 46px; color: #3a2200; background: linear-gradient(#ffe27a, #f5b70f);
  clip-path: polygon(0 0, 100% 0, calc(100% - 22px) 50%, 100% 100%, 0 100%, 22px 50%); }
.ub.C .t2 { display: inline-block; font-size: 15px; background: #3a2200; color: #ffe27a; padding: 3px 12px; border-radius: 999px; margin-top: 5px; }
`;
const variants = {
  A: { t1: 'You’ve unlocked an egg!', t2: 'Pick its colour →' },
  B: { t1: 'You’ve unlocked an egg!', t2: 'Tap to pick its colour' },
  C: { t1: 'You’ve unlocked an egg!', t2: 'Claim it!' },
};
const views = [['air-portrait', 820, 1180], ['mini-landscape', 1133, 744]];
const browser = await chromium.launch();
for (const [vn, w, h] of views) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.goto(`${origin}/?screen=charm-shelf-empty`);
  await page.waitForTimeout(2500);
  for (const [k, v] of Object.entries(variants)) {
    await page.evaluate(({ k, v, CSS }) => {
      document.getElementById('ub-css')?.remove();
      document.querySelector('.ub')?.remove();
      const st = document.createElement('style'); st.id = 'ub-css'; st.textContent = CSS; document.head.append(st);
      // Drawn first against the shelf's old unlock egg in its nest; since the game has the chosen ribbon, take its
      // pale egg and hide it, so only the mockup shows.
      const real = document.querySelector('.t-unlock');
      const egg = (real ?? document.querySelector('.t-shelf .own'))?.querySelector('svg')?.outerHTML ?? '';
      if (real) real.style.cssText = "position:absolute;visibility:hidden"; // hidden, not removed: the copied egg uses its gradients by id
      document.querySelector('.t-shelf').hidden = true;
      const box = document.createElement('div');
      box.className = `ub ${k}`;
      box.innerHTML = `<span class="sp" style="left:-14px;top:-12px">✦</span><span class="sp" style="right:-12px;bottom:-10px;font-size:15px">✦</span><span class="sp" style="right:18%;top:-16px;font-size:13px">✦</span><div class="eg">${egg}</div><div><div class="t1">${v.t1}</div><div class="t2">${v.t2}</div></div>`;
      const slot = document.querySelector('.t-slot');
      slot.style.display = 'flex'; slot.style.flexDirection = 'column'; slot.style.alignItems = 'center';
      slot.append(box);
    }, { k, v, CSS });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(out, `${k}--${vn}.png`) });
  }
}
await browser.close();
server.close();
