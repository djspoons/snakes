// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE, issue 270: node scripts/proto-back-parts/run.mjs <shots.json> <outdir>. Each shot: { name, ...__shot options }.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const [shotsFile, outDir] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const bundle = await build({ entryPoints: [join(here, 'page.js')], bundle: true, format: 'esm', write: false, logLevel: 'warning', loader: { '.png': 'dataurl' } });
const js = bundle.outputFiles[0].contents;
const server = createServer((q, r) => {
  const isJs = q.url.startsWith('/page.js');
  r.writeHead(200, { 'content-type': isJs ? 'text/javascript' : 'text/html' });
  r.end(isJs ? js : '<!doctype html><body style="margin:0"><script type="module" src="page.js"></script>');
}).listen(0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error('page:', m.text()); });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
for (const shot of JSON.parse(readFileSync(shotsFile, 'utf8'))) {
  const url = await page.evaluate((o) => window.__shot(o), shot);
  writeFileSync(join(outDir, `${shot.name}.png`), Buffer.from(url.split(',')[1], 'base64'));
  process.stdout.write('.');
}
console.log();
await browser.close();
server.close();
