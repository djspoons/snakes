// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The screens comparison on a pull request (issue 146; scripts/screens-compare.mjs): which screens count as changed,
// which are flagged as changed but not in the pull request's **Screens** list, and what the Preview comment shows
// inline. Driven as the Preview workflow drives it: two folders of screenshots and a description in, files out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const script = new URL('../scripts/screens-compare.mjs', import.meta.url).pathname;
const VIEWS = [
  { id: 'air-portrait', label: 'iPad Air (5th gen) portrait', w: 4, h: 6 },
  { id: 'air-landscape', label: 'iPad Air (5th gen) landscape', w: 6, h: 4 },
];

// A run of `npm run screens`, as screens.mjs writes it: { name: { view id: grey level } }, one flat image per view.
// A level can also be { level, w, h }, for an image of another size than its view. With `webp`, each PNG also gets a
// stand-in WebP beside it, as screens.mjs writes them: its bytes name the shot, so a test can tell which was published.
function run(dir, shots, { webp = false } = {}) {
  mkdirSync(dir, { recursive: true });
  const screens = Object.keys(shots).map((name) => ({ name, about: `about ${name}` }));
  writeFileSync(join(dir, 'screens.json'), JSON.stringify({ screens, views: VIEWS, ...(webp && { shown: 'webp' }) }));
  for (const [name, levels] of Object.entries(shots)) {
    for (const v of VIEWS) {
      const shot = levels[v.id] ?? 0;
      const { level, w = v.w, h = v.h } = typeof shot === 'object' ? shot : { level: shot };
      const png = new PNG({ width: w, height: h });
      png.data.fill(level);
      for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255;
      writeFileSync(join(dir, `${name}--${v.id}.png`), PNG.sync.write(png));
      if (webp) writeFileSync(join(dir, `${name}--${v.id}.webp`), `webp of ${dir.split('/').pop()} ${name} ${v.id}`);
    }
  }
}

// Compares a before and an after run, with a pull request description; returns the summary, the page's files and
// the comment.
function compare(before, after, body = '', options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'screens-compare-'));
  run(join(dir, 'before'), before, options);
  run(join(dir, 'after'), after, options);
  writeFileSync(join(dir, 'body.md'), body);
  const out = join(dir, 'out');
  execFileSync('node', [script, 'compare', '--before', join(dir, 'before'), '--after', join(dir, 'after'), '--out', out, '--body', join(dir, 'body.md')]);
  const comment = execFileSync('node', [script, 'comment', '--summary', join(out, 'summary.json'), '--page', 'https://x/screens/', '--play', 'https://x/']).toString();
  const summary = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
  const status = Object.fromEntries(summary.screens.map((s) => [s.name, s.status]));
  const changedViews = Object.fromEntries(summary.screens.map((s) => [s.name, s.views.map((v) => v.id)]));
  const page = readFileSync(join(out, 'index.html'), 'utf8');
  const read = (f) => readFileSync(join(out, f), 'utf8');
  return { summary, status, changedViews, files: readdirSync(out), read, page, comment };
}

const flat = (level) => ({ 'air-portrait': level, 'air-landscape': level });

test('a screen is changed in just the views whose pixels differ; new and gone screens are told apart (issue 146)', () => {
  const r = compare(
    { title: flat(10), end: flat(10), paused: flat(10), old: flat(10) },
    { title: flat(10), end: { 'air-portrait': 10, 'air-landscape': 200 }, paused: flat(200), fresh: flat(10) },
  );
  assert.deepEqual(r.status, { title: 'same', end: 'changed', paused: 'changed', fresh: 'added', old: 'removed' });
  assert.deepEqual(r.changedViews.end, ['air-landscape']);
  assert.deepEqual(r.changedViews.paused, ['air-portrait', 'air-landscape']);
  // Only what changed is published: nothing for an unchanged screen or view.
  assert.ok(!r.files.some((f) => f.startsWith('title--') || f.startsWith('end--air-portrait')));
  assert.ok(r.files.includes('end--air-landscape.before.png') && r.files.includes('end--air-landscape.after.png'));
});

test('a view that changed size counts as changed, and the page shows only images it published (issue 146)', () => {
  const r = compare({ end: flat(10), paused: flat(10) }, { end: { 'air-portrait': { level: 10, w: 5, h: 6 } }, paused: flat(200) });
  assert.deepEqual(r.changedViews.end, ['air-portrait']);
  const shown = [...r.page.matchAll(/src="([^"]+)"/g)].map(([, src]) => src);
  assert.ok(shown.includes('paused--air-portrait.diff.png'), 'a same-size change shows its difference');
  for (const src of shown) assert.ok(r.files.includes(src), `the page shows ${src}, which was published`);
});

test('a changed screen not in the Screens list is flagged; listed ones are not (issue 146)', () => {
  const before = { title: flat(10), end: flat(10), paused: flat(10) };
  const after = { title: flat(200), end: flat(200), paused: flat(10) };
  for (const [what, body] of [
    ['a Screens heading', 'Fixes #1\n\n## Screens\n\n- `end`: the Score moves up\n\n## Testing\n\n- `title` looked at'],
    ['a bold Screens line', 'Fixes #1\n\n**Screens**\n- `end`\n\n**Testing**\n- `title`'],
    ['bold lines with colons', 'Fixes #1\n\n**Screens:**\n- `end`\n\n**Testing**:\n- `title`'],
  ]) {
    const r = compare(before, after, body);
    const flagged = r.summary.screens.filter((s) => s.status !== 'same' && !s.listed).map((s) => s.name);
    assert.deepEqual(flagged, ['title'], what);
    assert.match(r.comment, /\[!WARNING\][\s\S]*not in this pull request's \*\*Screens\*\* list: `title`\./, what);
  }
  // With no Screens section, every changed screen is flagged.
  const none = compare(before, after, 'Fixes #1');
  assert.deepEqual(none.summary.screens.filter((s) => s.status !== 'same' && !s.listed).map((s) => s.name), ['title', 'end']);
});

test('the comment shows at most four changed screens inline, those not listed first (issue 146)', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  const before = Object.fromEntries(names.map((n) => [n, flat(10)]));
  const after = Object.fromEntries(names.map((n) => [n, flat(200)]));
  const r = compare(before, after, '## Screens\n\n`a` `b` `c` `d`');
  const inline = [...r.comment.matchAll(/^\| `([a-z]+)`/gm)].map((m) => m[1]);
  assert.deepEqual(inline, ['e', 'f', 'a', 'b']);
  // Every changed screen still gets its links.
  for (const n of names) assert.match(r.comment, new RegExp(`^- \`${n}\`.*\\(https://x/\\?screen=${n}\\)`, 'm'));
});

test('with nothing changed, the comment says so and flags nothing (issue 146)', () => {
  const r = compare({ title: flat(10) }, { title: flat(10) }, '## Screens\n\n`title`');
  assert.match(r.comment, /^\*\*Screens:\*\* none changed/);
  assert.doesNotMatch(r.comment, /WARNING/);
  assert.match(r.comment, /Listed but unchanged: `title`/);
});

test('with WebPs beside the screenshots, the WebPs are published and shown, compared on the PNGs (issue 250)', () => {
  const r = compare({ end: flat(10), paused: flat(10), old: flat(10) }, { end: flat(10), paused: flat(200), fresh: flat(10) }, '', { webp: true });
  // Pixels still decide: an unchanged screen publishes nothing, though its stand-in WebPs differ.
  assert.deepEqual(r.status, { end: 'same', paused: 'changed', fresh: 'added', old: 'removed' });
  assert.equal(r.read('paused--air-portrait.before.webp'), 'webp of before paused air-portrait');
  assert.equal(r.read('paused--air-portrait.after.webp'), 'webp of after paused air-portrait');
  assert.equal(r.read('fresh--air-portrait.after.webp'), 'webp of after fresh air-portrait');
  assert.equal(r.read('old--air-portrait.before.webp'), 'webp of before old air-portrait');
  assert.ok(r.files.includes('paused--air-portrait.diff.png'), 'the difference image stays a PNG');
  assert.ok(!r.files.some((f) => /\.(before|after)\.png$/.test(f)), 'no PNG before or after is published');
  const shown = [...r.page.matchAll(/src="([^"]+)"/g)].map(([, src]) => src);
  for (const src of shown) assert.ok(r.files.includes(src), `the page shows ${src}, which was published`);
  assert.match(r.comment, /src="https:\/\/x\/screens\/paused--air-portrait\.after\.webp"/);
});
