// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The parts-and-motion checker (spec 12, rules 1 to 9). npm run parts-check -- [options]
//   --models plain,wolf  which models (page.js MODELS; default plain,tiger,wolf,cute,eagle,humm,flukes,faces,fin,spikes); --proof adds every rule-breaking model;
//                        --only-proof runs the rule-breaking models alone
//   --scenes a,b          only these scenes of the motion set; --every N  check every Nth frame (default 2)
//   --workers N           browsers at once, each playing its share of the scenes (default 4)
//   --out dir             where the report goes (default parts-check-report/)
//   --update-known        write the faults found as the known ones (known-faults.json)
//   --write-seams         write the seam list (scripts/seam-list.json) from the bands found
// Bundles page.js, opens it in headless Chromium (software WebGL), plays the motion set on the game's model with the
// test Skin, and writes index.html (a row per rule, a fix hint and pictures of the first failing frames) and
// results.json. It fails (exit 1) when a Skin's shapes have a fault that known-faults.json doesn't list, or when a
// rule-breaking model doesn't fail its rule.

import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SCENES } from './scenes.js';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const PROOF = ['shape-off', 'collar-fade', 'round-off', 'bump-off', 'bend-old', 'loose-eyes', 'hat', 'one-slice', 'lab-jaw', 'tail-stiff', 'fold-off'];
const models = args.includes('--only-proof') ? PROOF : [...opt('--models', 'plain,tiger,wolf,cute,eagle,humm,flukes,faces,fin,spikes').split(','), ...(args.includes('--proof') ? PROOF : [])];
const every = +opt('--every', 2), workers = +opt('--workers', 4), outDir = opt('--out', join(root, 'parts-check-report'));
const scenes = opt('--scenes', null)?.split(',') ?? SCENES.map((s) => s.name);
const knownFile = join(here, 'known-faults.json'), seamFile = join(root, 'scripts/seam-list.json');
// a whole run: every scene, every 2nd frame, the run the known faults and the seam list are measured on
const whole = !opt('--scenes', null) && every === 2;
if (!whole && (args.includes('--update-known') || args.includes('--write-seams'))) {
  console.error('--update-known and --write-seams need a whole run: every scene, --every 2');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

const bundle = await build({ entryPoints: [join(here, 'page.js')], bundle: true, format: 'esm', write: false, logLevel: 'warning', loader: { '.png': 'dataurl' } });
const js = bundle.outputFiles[0].contents;
const server = createServer((q, r) => {
  const isJs = q.url.startsWith('/page.js');
  r.writeHead(200, { 'content-type': isJs ? 'text/javascript' : 'text/html' });
  r.end(isJs ? js : '<!doctype html><body style="margin:0"><script type="module" src="page.js"></script>');
}).listen(0);

// the scenes shared out over the browsers, longest first, each to the one with the least so far
const cost = (name) => { const s = SCENES.find((x) => x.name === name); return s.secs * s.snakes().length; };
const shares = Array.from({ length: Math.min(workers, scenes.length) }, () => ({ load: 0, scenes: [] }));
for (const name of [...scenes].sort((a, b) => cost(b) - cost(a))) { const w = shares.reduce((a, b) => (b.load < a.load ? b : a)); w.load += cost(name); w.scenes.push(name); }
const pages = await Promise.all(shares.map(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()); });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  return { browser, page };
}));

// one model: every browser plays its share, then the parts are put back together in the motion set's order
async function check(model) {
  const t0 = Date.now();
  const parts = await Promise.all(shares.map((w, k) => pages[k].page.evaluate((o) => window.__check(o), { model, every, scenes: w.scenes })));
  const order = (name) => scenes.indexOf(name);
  const r = { ...parts[0], frames: 0, secs: +((Date.now() - t0) / 1000).toFixed(1), bands: { neckD: 0, headU: -9, jawBand: 0, tailD: 0 } };
  for (const p of parts) {
    r.frames += p.frames;
    for (const k of Object.keys(r.bands)) r.bands[k] = Math.max(r.bands[k], p.bands[k]);
  }
  r.rules = parts[0].rules.map((ru, i) => {
    const all = parts.map((p) => p.rules[i]), kinds = {};
    for (const a of all) for (const [k, e] of Object.entries(a.kinds)) {
      const m = (kinds[k] ??= { frames: 0, scenes: {} });
      m.frames += e.frames;
      Object.assign(m.scenes, e.scenes);
    }
    for (const m of Object.values(kinds)) m.scenes = Object.fromEntries(Object.entries(m.scenes).sort((a, b) => order(a[0]) - order(b[0])));
    const examples = all.flatMap((a) => a.examples).sort((a, b) => order(a.scene) - order(b.scene) || a.t - b.t).filter((e, j, list) => list.findIndex((x) => x.kind === e.kind) === j).slice(0, 6);
    return { ...ru, frames: all.reduce((t, a) => t + a.frames, 0), checked: all.reduce((t, a) => t + a.checked, 0), worst: Math.max(...all.map((a) => a.worst)), kinds, examples, scenes: Object.assign({}, ...all.map((a) => a.scenes)) };
  });
  return r;
}

const results = [];
for (const model of models) {
  const r = await check(model);
  results.push(r);
  console.log(`${model}: ${r.frames} frames in ${r.secs} s · bands ${JSON.stringify(r.bands)}`);
  for (const ru of r.rules) {
    console.log(`  ${ru.frames ? 'FAIL' : 'pass'} ${ru.id} ${ru.name}: ${ru.frames}/${ru.checked} frames`);
    for (const [k, e] of Object.entries(ru.kinds)) console.log(`     ${e.frames} × ${k} ${JSON.stringify(e.scenes)}`);
  }
}
await Promise.all(pages.map((p) => p.browser.close()));
server.close();

// the verdict. Each Skin's shapes: no fault beyond the known ones, kind by kind and scene by scene (a fault the model is
// yet to be rid of is listed there, so CI still catches a new one). A rule-breaking model: it fails its rule.
const known = existsSync(knownFile) ? JSON.parse(readFileSync(knownFile, 'utf8')) : {};
const problems = [];
for (const r of results) {
  if (r.rule) {
    const ru = r.rules.find((x) => x.id === r.rule);
    // a model that names the kind of fault it must show (its Skin's shapes have other faults under the same rule) must
    // show that kind; a part of the motion set may hold no scene that breaks the rule, so only a whole run can say it isn't caught
    const caught = r.kind ? Object.keys(ru.kinds).some((k) => k.startsWith(r.kind)) : ru.frames > 0;
    const what = `rule ${r.rule}${r.kind ? ` ("${r.kind} …")` : ''}`;
    r.verdict = caught ? `fails ${what}, as it must` : whole ? `does not fail ${what}` : `did not fail ${what} in this part of the motion set`;
    if (!caught && whole) problems.push(`${r.model}: ${r.verdict}`);
    continue;
  }
  const extra = [];
  for (const ru of r.rules) for (const [k, e] of Object.entries(ru.kinds)) for (const [scene, n] of Object.entries(e.scenes)) {
    const was = known[r.model]?.[ru.id]?.[k]?.[scene] ?? 0;
    if (n > was) extra.push(`rule ${ru.id} in ${scene}: ${n} frames of "${k}" (known: ${was})`);
  }
  r.verdict = extra.length ? `${extra.length} faults beyond the known ones` : 'no fault beyond the known ones';
  r.extra = extra;
  if (extra.length && whole && !args.includes('--update-known')) problems.push(...extra.map((x) => `${r.model}: ${x}`));
}
if (args.includes('--update-known')) {
  const out = { ...known };
  for (const r of results.filter((x) => !x.rule)) {
    out[r.model] = {};
    for (const ru of r.rules) for (const [k, e] of Object.entries(ru.kinds)) ((out[r.model][ru.id] ??= {})[k] = e.scenes);
  }
  writeFileSync(knownFile, JSON.stringify(out, null, 1) + '\n');
  console.log(`known faults written to ${knownFile}`);
}
if (args.includes('--write-seams')) {
  const m = (k) => Math.max(...results.filter((x) => !x.rule).map((x) => x.bands[k]));
  const s = results[0].seams;
  writeFileSync(seamFile, JSON.stringify({
    about: 'The seam list (spec 12), written by the parts-and-motion checker (npm run parts-check -- --write-seams) and read by the Skin checker. Bands in head radii (hr).',
    sliding: {
      'head-neck': { neck: s.neckD, headBackRimTo: s.headU, measured: { neck: +m('neckD').toFixed(2), head: +m('headU').toFixed(2) } },
      // (measured only where the two lips meet with no step in depth between them: null when none was seen)
      'mouth-line': { band: s.jawBand, measured: m('jawBand') ? +m('jawBand').toFixed(2) : null },
    },
    fixed: results[0].fixedParts, // the Parts library ids of every Part with a fixed seam
  }, null, 1) + '\n');
  console.log(`seam list written to ${seamFile}`);
}

writeFileSync(join(outDir, 'results.json'), JSON.stringify(results.map(({ rules, ...r }) => ({ ...r, rules: rules.map(({ examples, ...x }) => x) })), null, 1));
const HINT = {
  1: "Check each Snake's depth slice (order) and that the lower jaw is drawn in its far pass, under every other Snake.",
  2: 'Check the crossing bump: the stretch nearer the head must be lifted over the one farther back.',
  3: 'Something meets the body or the head without a seam of the seam list there: lift the head or the Part clear, or move the Part off the collar.',
  4: "A seam has moved out of its band: keep the collar at its length, and the head's back rim behind the seam list's line.",
  5: 'A fixed Part must be one rigid piece anchored behind the hinge (or wholly ahead of it), so it neither bends nor slides as the mouth opens.',
  6: 'Only the upper head ahead of the hinge may move as the mouth opens.',
  7: 'The body bends tighter than 1.5 body radii somewhere: check the rounding of Bounce corners and curls.',
  8: 'The pattern is blended or faded somewhere on the body: the collar edge must be crisp.',
  9: 'A Part reaches outside the head box: 1.6 hr out, 1.3 hr up, behind the eyes.',
};
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const nth = every === 1 ? '' : `${every}${every === 2 ? 'nd' : every === 3 ? 'rd' : 'th'} `;
let html = `<!doctype html><meta charset="utf-8"><title>Parts-and-motion checker report</title><style>body{font:15px system-ui;margin:20px;background:#fafafa}table{border-collapse:collapse;margin:8px 0 20px}td,th{border:1px solid #ccc;padding:4px 8px;vertical-align:top}.f{color:#b00;font-weight:bold}.p{color:#070}img{border:1px solid #888;margin:2px}</style>
<h1>Parts-and-motion checker report</h1><p>${problems.length ? `<b class="f">${problems.length} problems:</b> ${problems.map(esc).join('; ')}` : '<b class="p">No problems.</b>'}</p><p>The motion set (spec 12) on the game's model with the test Skin, every ${nth}frame. <b>How to read a picture:</b> each is cropped round the first fault of its kind and zoomed 2&times;. Left: the test Skin as drawn (body blue with yellow bars, belly pale, upper head purple, lower jaw orange, ears and add-ons magenta). Right: the same pixels by part, the body darker the farther it is from the head. Each magenta ring marks one pixel where the rule failed.</p>`;
for (const r of results) {
  html += `<h2>${esc(r.label)} (${esc(r.model)}): ${esc(r.verdict)}</h2><p>${r.frames} frames checked in ${r.secs} s. Bands measured: the head–neck seam to ${r.bands.neckD.toFixed(2)} hr down the neck (seam list ${r.seams.neckD}) and to u = ${r.bands.headU.toFixed(2)} hr on the head (seam list ${r.seams.headU}); the mouth line within ${r.bands.jawBand.toFixed(2)} hr (seam list ${r.seams.jawBand})${r.bands.tailD ? `; the tail end's seam within ${r.bands.tailD.toFixed(2)} r of the tail's tip (most ${r.seams.tailD})` : ''}.${r.extra?.length ? `<br><b class="f">Beyond the known faults:</b> ${r.extra.map(esc).join('; ')}` : ''}</p><table><tr><th>Rule</th><th>Result</th><th>What it found</th><th>Fix hint</th><th>First failing frames</th></tr>`;
  for (const ru of r.rules) {
    html += `<tr><td>${ru.id}. ${esc(ru.name)}</td><td class="${ru.frames ? 'f' : 'p'}">${ru.frames ? `fails in ${ru.frames} of ${ru.checked} frames` : 'passes'}</td><td>${Object.entries(ru.kinds).sort((a, b) => b[1].frames - a[1].frames).map(([k, e]) => `<b>${esc(k.replace(/#/g, '…'))}</b>: ${e.frames} frames (${Object.entries(e.scenes).map(([s, n]) => `${esc(s)} ${n}`).join(', ')})`).join('<br>')}</td><td>${ru.frames ? esc(HINT[ru.id]) : ''}</td><td>${ru.examples.map((e) => `<figure style="display:inline-block;margin:2px"><img src="${e.image}" width="726"><figcaption>${esc(e.scene)} at ${e.t} s: ${esc(e.note)}${e.count > 1 ? ` (+${e.count - 1} more)` : ''}</figcaption></figure>`).join('')}</td></tr>`;
  }
  html += '</table>';
}
writeFileSync(join(outDir, 'index.html'), html);
console.log(`report: ${join(outDir, 'index.html')}`);
if (problems.length) { console.error(`${problems.length} problems:\n  ${problems.join('\n  ')}`); process.exitCode = 1; }
