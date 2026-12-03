// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// `npm run dev`: serves the game page (src/index.html) on http://localhost:8082 with src/app/main.js bundled as
// main.js beside it, rebuilt on every reload. No launcher or service worker here, and the version is 'dev',
// so src/app/versions.js stays quiet.
import { context } from 'esbuild';

const ctx = await context({
  entryPoints: ['src/app/main.js'],
  bundle: true,
  format: 'esm',
  target: 'safari16',
  loader: { '.png': 'dataurl' }, // art from assets/ goes inside main.js, so it works offline
  sourcemap: true,
  outfile: 'src/main.js',
  define: { __VERSION__: JSON.stringify('dev') },
  logLevel: 'info',
});
await ctx.serve({ servedir: 'src', port: 8082 });
