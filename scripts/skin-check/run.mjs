// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Skin checker (spec 12): npm run skin-check [-- --out <folder>]. Checks every Skin in skins/ against rules 10
// to 15, prints what fails, and writes report.html (default folder: skin-check-report/). Exits 1 if any Skin fails.
// It takes a few seconds, and CI runs it on every pull request.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { checkSkin, RULES } from './check.js';
import { readSkin, readSeams, skinNames, SKINS } from './read.js';

const args = process.argv.slice(2);
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'skin-check-report';
const seams = readSeams();

// The pattern, faded, with the pixels that fail in magenta.
function marked(layers, w, marks) {
  const png = new PNG({ width: w, height: layers[0].length / w });
  for (let i = 0; i < layers[0].length; i++) png.data.set([0, 1, 2].map((c) => 130 + (layers[c] ?? layers[0])[i] * (layers.length > 1 ? 0.25 : 0.45)).concat(255), i * 4);
  for (const [x, y] of marks) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < png.height) png.data.set([255, 0, 255, 255], ((y + dy) * w + x + dx) * 4);
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}

const label = (rule) => (rule === 'layers' ? '' : `Rule ${rule}: `) + RULES[rule].title;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
let html = '<!doctype html><meta charset="utf-8"><title>Skin checker report</title><style>body{font:15px system-ui;margin:24px;max-width:1100px}td,th{border:1px solid #ccc;padding:6px 8px;vertical-align:top;text-align:left}table{border-collapse:collapse}.fail{color:#b00;font-weight:bold}.pass{color:#070}img{max-width:512px;border:1px solid #888}</style><h1>Skin checker report</h1><p>Every Skin against rules 10 to 15 (spec, section 12). Magenta marks the pixels that fail.</p>';
let failed = false;
for (const name of skinNames()) {
  const it = readSkin(join(SKINS, name)), results = checkSkin(it, seams);
  const bad = results.filter((r) => !r.pass);
  failed ||= bad.length > 0;
  console.log(`${name}: ${bad.length ? 'FAILS' : 'passes'}`);
  for (const r of bad) console.log(`  ${label(r.rule)}: ${r.detail}\n    How to fix it: ${RULES[r.rule].hint}`);
  html += `<h2>${esc(name)}</h2><table><tr><th>Rule</th><th>Result</th><th>What it found</th></tr>`;
  for (const r of results) {
    html += `<tr><td>${esc(label(r.rule))}</td><td class="${r.pass ? 'pass' : 'fail'}">${r.pass ? 'passes' : 'fails'}</td><td>${esc(r.detail)}`;
    if (!r.pass) html += `<p><b>How to fix it:</b> ${esc(RULES[r.rule].hint)}</p>`;
    if (r.picture) html += `<img alt="${r.picture}.png" src="${marked(it[r.picture], r.picture === 'body' ? 512 : 256, r.marks)}">`;
    html += '</td></tr>';
  }
  html += '</table>';
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'report.html'), html);
console.log(`Report: ${join(out, 'report.html')}`);
process.exitCode = failed ? 1 : 0;
