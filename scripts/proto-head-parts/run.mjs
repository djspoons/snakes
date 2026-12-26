// PROTOTYPE (issue 268, throwaway): node scripts/proto-head-parts/run.mjs <out dir> <skin,skin> [pose,pose]
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const [out, skinArg, poseArg] = process.argv.slice(2);
const poses = (poseArg ?? 'toward,right,away,quarter,open,turn,bounce,cross,game').split(',');
mkdirSync(out, { recursive: true });
const bundle = await build({ entryPoints: [join(here, 'page.js')], bundle: true, format: 'esm', write: false, logLevel: 'warning', loader: { '.png': 'dataurl' } });
const js = bundle.outputFiles[0].contents;
const server = createServer((q, r) => {
  const isJs = q.url.startsWith('/page.js');
  r.writeHead(200, { 'content-type': isJs ? 'text/javascript' : 'text/html' });
  r.end(isJs ? js : '<!doctype html><body style="margin:0"><script type="module" src="page.js"></script>');
}).listen(0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => console.error('page:', m.text()));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
for (const skin of skinArg.split(',')) for (const pose of poses) {
  const url = await page.evaluate(([a, b]) => window.__shoot(a, b), [skin, pose]);
  writeFileSync(join(out, `${skin}--${pose}.png`), Buffer.from(url.split(',')[1], 'base64'));
  console.log(skin, pose);
}
await browser.close();
server.close();
