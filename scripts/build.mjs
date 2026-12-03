// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// `npm run build -- <N>` writes dist/, ready to copy into the gh-pages branch's game/ folder:
//   dist/index.html            the launcher (never changes; the Home Screen icon points at it)
//   dist/sw.js                 the service worker
//   dist/manifest.webmanifest  and the icons, so the Home Screen app opens full screen
//   dist/latest.json           { "version": N }; publish it last, after the version folder
//   dist/v<N>/                 this version: index.html, main.js and files.json (the list of the folder's
//                              files, which the service worker downloads). Once published it never changes.
// Options (used by scripts/offline-check.mjs): --out <dir>, --page <html file>, --entry <js file>.
// Spec: docs/spec/v1.md section 10.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const out = option('--out', 'dist');
const page = option('--page', 'src/index.html');
const entry = option('--entry', 'src/app/main.js');

const arg = args[0] ?? '';
const version = Number(arg);
if (!/^[1-9]\d*$/.test(arg) || !Number.isSafeInteger(version)) {
  console.error('Usage: npm run build -- <version number>   (a whole number, one more than the last published version)');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
const folder = join(out, `v${version}`);
mkdirSync(folder, { recursive: true });
await build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'safari16',
  loader: { '.png': 'dataurl' }, // art from assets/ goes inside main.js, so it works offline
  outfile: join(folder, 'main.js'),
  define: { __VERSION__: String(version) },
  logLevel: 'warning',
});
copyFileSync(page, join(folder, 'index.html'));
writeFileSync(join(folder, 'files.json'), JSON.stringify([...readdirSync(folder), 'files.json'].sort()) + '\n');

for (const file of ['index.html', 'manifest.webmanifest', 'sw.js']) copyFileSync(join('src/launcher', file), join(out, file));
for (const file of ['icon-180.png', 'icon-192.png', 'icon-512.png']) copyFileSync(join('assets/icons', file), join(out, file));
writeFileSync(join(out, 'latest.json'), JSON.stringify({ version }) + '\n');
console.log(`Built version ${version} into ${out}/`);
