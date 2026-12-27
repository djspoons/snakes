// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE, issue 270: node scripts/proto-back-parts/film.mjs <films.json> <outdir>: each film's frames as JPEGs in <outdir>/<name>/.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const [filmsFile, outDir] = process.argv.slice(2);
const bundle = await build({ entryPoints: [join(here, 'page.js')], bundle: true, format: 'esm', write: false, logLevel: 'warning', loader: { '.png': 'dataurl' } });
const js = bundle.outputFiles[0].contents;
const server = createServer((q, r) => {
  const isJs = q.url.startsWith('/page.js');
  r.writeHead(200, { 'content-type': isJs ? 'text/javascript' : 'text/html' });
  r.end(isJs ? js : '<!doctype html><body style="margin:0"><script type="module" src="page.js"></script>');
}).listen(0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
for (const film of JSON.parse(readFileSync(filmsFile, 'utf8'))) {
  const frames = await page.evaluate((o) => window.__film(o), film);
  const dir = join(outDir, film.name);
  mkdirSync(dir, { recursive: true });
  frames.forEach((u, i) => writeFileSync(join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(u.split(',')[1], 'base64')));
  console.log(film.name, frames.length);
}
await browser.close();
server.close();
