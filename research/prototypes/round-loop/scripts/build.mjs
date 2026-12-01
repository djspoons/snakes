// PROTOTYPE build: `npm run build -- <N>` writes dist/ ready to copy to gh-pages round-loop/:
//   dist/index.html   the launcher (never changes)
//   dist/latest.json  { "version": N }, fetched with no-store, names the version the launcher opens
//   dist/v<N>/        this version's page and bundle; once published, a version folder never changes
// "Getting new versions onto the iPad without the 10-minute wait" (djspoons/snakes issue 18), prototype half.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const version = Number(process.argv[2]);
if (!Number.isInteger(version) || version < 1) {
  console.error('Usage: npm run build -- <version number>   (one more than the last published version)');
  process.exit(1);
}
rmSync('dist', { recursive: true, force: true });
mkdirSync(`dist/v${version}`, { recursive: true });
await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'safari16',
  outfile: `dist/v${version}/main.js`,
  define: { __VERSION__: String(version) },
  logLevel: 'warning',
});
cpSync('index.html', `dist/v${version}/index.html`);
cpSync('launcher/index.html', 'dist/index.html');
writeFileSync('dist/latest.json', JSON.stringify({ version }) + '\n');
console.log(`Built version ${version} into dist/`);
