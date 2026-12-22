// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The parts-and-motion checker (spec 12): node scripts/parts-check/run.mjs [--skins plain,tiger] [--scenes a,b]
// [--every 2] [--out dir]. Bundles page.js, opens it in headless Chromium (software WebGL), plays the motion set on
// the game's model once per Skin's shapes, and writes an HTML report and the results as JSON. Exits 1 if any rule fails.

import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const outDir = opt('--out', join(root, 'parts-check-report'));
const skins = opt('--skins', 'plain,tiger').split(',');
mkdirSync(outDir, { recursive: true });

const bundle = await build({
  entryPoints: [join(here, 'page.js')], bundle: true, format: 'esm', write: false, logLevel: 'warning',
  loader: { '.png': 'dataurl' },
});
const js = bundle.outputFiles[0].contents;
const page0 = '<!doctype html><body style="margin:0"><script type="module" src="page.js"></script>';
const server = createServer((q, r) => {
  const js1 = q.url.startsWith('/page.js');
  r.writeHead(200, { 'content-type': js1 ? 'text/javascript' : 'text/html' });
  r.end(js1 ? js : page0);
}).listen(0);

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()); });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });

const results = [];
for (const skin of skins) {
  const r = await page.evaluate((o) => window.__check(o), { skin, every: +opt('--every', 2), scenes: opt('--scenes', null)?.split(',') ?? null });
  results.push({ skin, ...r });
  console.log(`${skin}: ${r.frames} frames in ${r.secs} s · bands ${JSON.stringify(r.bands)}`);
  for (const ru of r.rules) {
    console.log(`  ${ru.frames ? 'FAIL' : 'pass'} ${ru.id} ${ru.name}: ${ru.frames}/${ru.checked} frames`);
    for (const [k, e] of Object.entries(ru.kinds)) console.log(`     ${e.frames} × ${k} ${JSON.stringify(e.scenes)}`);
  }
}
await browser.close();
server.close();

writeFileSync(join(outDir, 'results.json'), JSON.stringify(results.map(({ rules, ...r }) => ({ ...r, rules: rules.map(({ examples, ...x }) => x) })), null, 1));
// the report: a section per Skin's shapes, a row per rule, and pictures of the first failing frames
const HINT = {
  1: 'Check each Snake\'s depth slice (order) and that the lower jaw is drawn in its far pass, under every other Snake.',
  2: 'Check the crossing bump: the stretch nearer the head must be lifted over the one farther back.',
  3: 'Something meets the body or the head without a seam of the seam list there: lift the head or the Part clear, or move the Part off the collar.',
  4: 'A seam has moved out of its band: keep the collar at its length, and the head\'s back rim behind the seam list\'s line.',
  5: 'A fixed Part must be one rigid piece anchored behind the hinge (or wholly ahead of it), so it neither bends nor slides as the mouth opens.',
  6: 'Only the upper head ahead of the hinge may move as the mouth opens.',
  7: 'The body bends tighter than 1.5 body radii somewhere: check the rounding of Bounce corners and curls.',
  8: 'The pattern is blended or faded somewhere on the body: the collar edge must be crisp.',
  9: 'A Part reaches outside the head box: 1.6 hr out, 1.3 hr up, behind the eyes.',
};
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
let html = `<!doctype html><meta charset="utf-8"><title>Parts-and-motion checker report</title><style>body{font:15px system-ui;margin:20px;background:#fafafa}table{border-collapse:collapse;margin:8px 0 20px}td,th{border:1px solid #ccc;padding:4px 8px;vertical-align:top}.f{color:#b00;font-weight:bold}.p{color:#070}img{border:1px solid #888;margin:2px}</style>
<h1>Parts-and-motion checker report</h1><p>The motion set (spec 12) on the game's model with the test Skin, every ${+opt('--every', 2)}${+opt('--every', 2) === 2 ? 'nd' : 'th'} frame. <b>How to read a picture:</b> each is cropped round the first fault in that frame and zoomed 2&times;. Left: the test Skin as drawn (body blue with yellow stripes, belly pale, upper head purple, lower jaw orange, ears magenta). Right: the same pixels by part, the body darker the farther it is from the head. Each magenta ring marks one pixel where the rule failed.</p>`;
for (const r of results) {
  html += `<h2>${esc(r.skin)}'s shapes</h2><p>${r.frames} frames checked in ${r.secs} s. Bands measured: the head–neck seam to ${r.bands.neckD.toFixed(2)} hr down the neck (seam list ${r.seams.neckD}) and to u = ${r.bands.headU.toFixed(2)} hr on the head (seam list ${r.seams.headU}); the mouth line within ${r.bands.jawBand.toFixed(2)} hr (seam list ${r.seams.jawBand}).</p><table><tr><th>Rule</th><th>Result</th><th>What it found</th><th>Fix hint</th><th>First failing frames</th></tr>`;
  for (const ru of r.rules) {
    html += `<tr><td>${ru.id}. ${esc(ru.name)}</td><td class="${ru.frames ? 'f' : 'p'}">${ru.frames ? `fails in ${ru.frames} of ${ru.checked} frames` : 'passes'}</td><td>${Object.entries(ru.kinds).sort((a, b) => b[1].frames - a[1].frames).map(([k, e]) => `<b>${esc(k.replace(/#/g, '…'))}</b>: ${e.frames} frames (${Object.entries(e.scenes).map(([s, n]) => `${esc(s)} ${n}`).join(', ')})`).join('<br>')}</td><td>${ru.frames ? esc(HINT[ru.id]) : ''}</td><td>${ru.examples.map((e) => `<figure style="display:inline-block;margin:2px"><img src="${e.image}" width="726"><figcaption>${esc(e.scene)} at ${e.t} s: ${esc(e.note)}${e.count > 1 ? ` (+${e.count - 1} more)` : ''}</figcaption></figure>`).join('')}</td></tr>`;
  }
  html += '</table>';
}
writeFileSync(join(outDir, 'index.html'), html);
console.log(`report: ${join(outDir, 'index.html')}`);
process.exitCode = results.some((r) => r.rules.some((x) => x.frames)) ? 1 : 0;
