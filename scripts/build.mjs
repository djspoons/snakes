// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// `npm run build -- <N>` writes dist/, ready to copy into the gh-pages branch's game/ folder:
//   dist/index.html            the launcher (the Home Screen icon points at it)
//   dist/sw.js                 the service worker
//   dist/manifest.webmanifest  linked where the browser installs from one, and by older versions (spec section 10); and the icons
//   dist/charm/egg/            the Charm page every egg's Charm link points to, and its preview picture (spec section 8.11)
//   dist/latest.json           { "version": N }; publish it last, after the version folder
//   dist/v<N>/                 this version: index.html, main.js and files.json (the list of the folder's
//                              files, which the service worker downloads). Once published it never changes.
// Options (used by scripts/offline-check.mjs): --out <dir>, --page <html file>, --entry <js file>.
// --preview <pull request number> builds a Preview Build (spec section 14) for scripts/preview.sh: the page never saves
// a Best Score or Charms and says which pull request it is, and dist/ holds only the launcher page, latest.json and v<N>/,
// ready to copy into preview/pr<number>/, and the Charm page, which forwards to that Preview Build. No service worker, manifest or icons: the origin's caches are shared, and
// a second service worker would delete the real game's offline copy.
// Spec: docs/spec/v1.md section 10.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const out = option('--out', 'dist');
const page = option('--page', 'src/index.html');
const entry = option('--entry', 'src/app/main.js');
const preview = option('--preview', null);
if (preview !== null && !/^[1-9]\d*$/.test(preview)) {
  console.error('--preview takes a pull request number');
  process.exit(1);
}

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
  outfile: join(folder, 'main.js'),
  define: { __VERSION__: String(version), __PREVIEW__: preview === null ? 'null' : preview },
  loader: { '.png': 'dataurl' }, // the Skins' pictures (spec 8.2), folded into main.js
  logLevel: 'warning',
});
copyFileSync(page, join(folder, 'index.html'));
const FONT = 'vendor/nunito/nunito.woff2'; // the game's typeface, at the path the page asks for (issue 311)
mkdirSync(join(folder, 'vendor/nunito'), { recursive: true });
copyFileSync(join('src', FONT), join(folder, FONT));
const top = readdirSync(folder).filter((f) => f !== 'vendor');
writeFileSync(join(folder, 'files.json'), JSON.stringify([...top, FONT, 'files.json'].sort()) + '\n');

copyFileSync('src/launcher/index.html', join(out, 'index.html'));
mkdirSync(join(out, 'charm/egg'), { recursive: true });
copyFileSync('src/launcher/charm/egg/index.html', join(out, 'charm/egg/index.html'));
copyFileSync('assets/charm-egg-preview.png', join(out, 'charm/egg/preview.png'));
if (preview === null) {
  for (const file of ['manifest.webmanifest', 'sw.js']) copyFileSync(join('src/launcher', file), join(out, file));
  for (const file of ['icon-180.png', 'icon-192.png', 'icon-512.png']) copyFileSync(join('assets/icons', file), join(out, file));
}
writeFileSync(join(out, 'latest.json'), JSON.stringify({ version }) + '\n');
console.log(`Built ${preview === null ? '' : `the Preview Build of pull request ${preview}, `}version ${version} into ${out}/`);
