import { build } from 'esbuild';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
const bundle = await build({ entryPoints: [new URL('./page.js', import.meta.url).pathname], bundle: true, format: 'esm', write: false, logLevel: 'error', loader: { '.png': 'dataurl' } });
const js = bundle.outputFiles[0].contents;
const server = createServer((q, r) => { const isJs = q.url.startsWith('/page.js'); r.writeHead(200, { 'content-type': isJs ? 'text/javascript' : 'text/html' }); r.end(isJs ? js : '<!doctype html><body style="margin:0"><script type="module" src="page.js"></script>'); }).listen(0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
const jobs = JSON.parse(process.argv[2]);
for (const j of jobs) { const r = await page.evaluate(([fn, o]) => window[fn](o), j); console.log(JSON.stringify({ job: (j[1].scene ?? "") + " " + (j[1].f ?? ""), res: r })); }
await browser.close(); server.close();
