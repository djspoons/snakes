// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 10: a merge to main publishes when it changes what the build reads. The Publish workflow's paths filter has
// to name every file scripts/build.mjs copies, or a change to that file alone never goes live (issue 316: the
// Charm link's preview picture).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8');
const build = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');

// The paths filter, as globs turned into regular expressions ('**' any depth, '*' within one folder).
const globs = [...workflow.matchAll(/^\s+- '([^']+)'/gm)].map(([, g]) =>
  new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*') + '$'));

test('the Publish workflow watches every file the build copies from outside src/', () => {
  // Every quoted path in the build under assets/ or src/; src/** is watched whole, so this checks assets/ really.
  const read = [...build.matchAll(/'((?:assets|src)\/[^']+\.[a-z0-9]+)'/g)].map(([, p]) => p);
  assert.ok(read.includes('assets/charm-egg-preview.png'), 'the build copies the preview picture');
  for (const path of read) assert.ok(globs.some((g) => g.test(path)), `Publish runs when ${path} changes`);
});

test('the icons the build copies from assets/icons are watched too', () => {
  assert.ok(globs.some((g) => g.test('assets/icons/icon-180.png')));
});
