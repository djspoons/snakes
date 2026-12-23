// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Compares two runs of `npm run screens` (scripts/screens.mjs), a pull request's base and the pull request, for the
// Preview workflow: which screens changed, a before/after page to publish with the Preview Build, and the text for the
// Preview comment (docs/process.md, step 2).
//   node scripts/screens-compare.mjs compare --before <dir> --after <dir> --out <dir>
//        [--body <file>] [--before-label <text>] [--after-label <text>]
//     Writes, to --out: index.html, the before/after page; a before, an after and a difference image (the changed
//     pixels on clear, a PNG) for each view that changed (and the after images of a new screen, the before images of one that's gone); summary.json.
//     --body is the pull request's description: the screen names in backticks in its **Screens** section are the
//     screens it means to change, and any other screen that changed is flagged.
//     The before and after images are the WebPs screens.mjs writes beside its PNGs, when both runs have them
//     (screens.json's `shown`), so the site holds a sixth as much (issue 250); else the PNGs. Pixels are compared on
//     the PNGs either way.
//   node scripts/screens-compare.mjs comment --summary <summary.json> --page <url> --play <url>
//     Prints the Markdown for the Preview comment: up to INLINE changed screens inline, before and after, one view
//     each, then a link for each to the before/after page (--page, where --out is published) and to the Preview Build
//     opened at that screen (--play).
// A view counts as changed when pixelmatch finds any pixel that differs (threshold 0.1, smoothed edges left out):
// screens.mjs takes the same pictures every run, so nothing else differs.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const INLINE = 4;
const INLINE_VIEW = 'air-portrait'; // the view shown inline when it changed; else the screen's first that did

const [command, ...args] = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const required = (name) => option(name, null) ?? usage();
function usage() {
  console.error('Usage: screens-compare.mjs compare --before <dir> --after <dir> --out <dir> [--body <file>] [--before-label <text>] [--after-label <text>]');
  console.error('       screens-compare.mjs comment --summary <summary.json> --page <url> --play <url>');
  process.exit(1);
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The screen names in backticks in the **Screens** section of a pull request's description: from a heading or a bold
// line that says Screens, to the next heading or bold line. null when there's no such section.
function listedScreens(body) {
  const lines = body.replace(/\r/g, '').split('\n');
  const start = lines.findIndex((l) => /^\s*(#{1,6}\s*Screens\s*:?\s*|\*\*Screens:?\*\*:?\s*)$/i.test(l));
  if (start < 0) return null;
  const names = new Set();
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#{1,6}\s|\*\*[^*]+\*\*:?\s*$)/.test(line)) break;
    for (const [, name] of line.matchAll(/`([a-z0-9-]+)`/g)) names.add(name);
  }
  return names;
}

function compare() {
  const before = required('--before');
  const after = required('--after');
  const out = required('--out');
  const body = option('--body', null);
  const listed = body ? listedScreens(readFileSync(body, 'utf8')) : null;
  const read = (dir) => JSON.parse(readFileSync(join(dir, 'screens.json'), 'utf8'));
  const b = read(before);
  const a = read(after);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const beforeNames = new Set(b.screens.map((s) => s.name));
  const afterNames = new Set(a.screens.map((s) => s.name));
  const all = [...a.screens, ...b.screens.filter((s) => !afterNames.has(s.name))];
  const views = a.views;
  const shown = a.shown === 'webp' && b.shown === 'webp' ? 'webp' : 'png';
  const file = (name, view, kind) => `${name}--${view}.${kind}.${kind === 'diff' ? 'png' : shown}`;
  const shot = (dir, name, view) => join(dir, `${name}--${view}.${shown}`);
  const screens = all.map(({ name, about }) => {
    const status = !beforeNames.has(name) ? 'added' : !afterNames.has(name) ? 'removed' : 'same';
    const s = { name, about, status, listed: listed?.has(name) ?? false, views: [] };
    for (const v of views) {
      const bp = join(before, `${name}--${v.id}.png`);
      const ap = join(after, `${name}--${v.id}.png`);
      if (status === 'added') {
        copyFileSync(shot(after, name, v.id), join(out, file(name, v.id, 'after')));
        s.views.push({ ...v, pixels: null });
      } else if (status === 'removed') {
        if (!existsSync(bp)) continue;
        copyFileSync(shot(before, name, v.id), join(out, file(name, v.id, 'before')));
        s.views.push({ ...v, pixels: null });
      } else {
        const x = PNG.sync.read(readFileSync(bp));
        const y = PNG.sync.read(readFileSync(ap));
        let pixels;
        let diff = null;
        if (x.width !== y.width || x.height !== y.height) pixels = x.width * x.height;
        else {
          diff = new PNG({ width: x.width, height: x.height });
          pixels = pixelmatch(x.data, y.data, diff.data, x.width, x.height, { threshold: 0.1, diffMask: true });
        }
        if (!pixels) continue;
        copyFileSync(shot(before, name, v.id), join(out, file(name, v.id, 'before')));
        copyFileSync(shot(after, name, v.id), join(out, file(name, v.id, 'after')));
        if (diff) writeFileSync(join(out, file(name, v.id, 'diff')), PNG.sync.write(diff));
        // A view whose size changed has no difference image: every pixel counts as changed.
        s.views.push({ ...v, pixels, diff: Boolean(diff) });
      }
    }
    if (status === 'same' && s.views.length) s.status = 'changed';
    return s;
  });

  const summary = {
    before: option('--before-label', before),
    after: option('--after-label', after),
    listed: listed ? [...listed].filter((n) => beforeNames.has(n) || afterNames.has(n)) : null,
    views: views.length,
    shown,
    screens,
  };
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
  writeFileSync(join(out, 'index.html'), page(summary));
  const n = (st) => screens.filter((s) => s.status === st).length;
  console.log(`${n('changed')} changed, ${n('added')} new, ${n('removed')} gone, ${n('same')} unchanged; ${unlisted(summary).length} not listed`);
}

// The file name of a view's before, after or difference image, as compare() wrote it.
const picture = (summary, name, view, kind) => `${name}--${view}.${kind}.${kind === 'diff' ? 'png' : (summary.shown ?? 'png')}`;

// The screens that changed, came or went without being in the **Screens** list.
const touched = (summary) => summary.screens.filter((s) => s.status !== 'same');
const unlisted = (summary) => touched(summary).filter((s) => !s.listed);
const listedSame = (summary) => (summary.listed ?? []).filter((n) => summary.screens.find((s) => s.name === n)?.status === 'same');

function page(summary) {
  const notListed = unlisted(summary);
  const height = (v) => (v.h > v.w ? 300 : 225);
  const figure = (src, caption, v) =>
    src ? `<figure><a href="${src}"><img src="${src}" loading="lazy" style="height:${height(v)}px"></a><figcaption>${esc(caption)}</figcaption></figure>` : '';
  // The difference image is a mask, the changed pixels in red on clear: shown over a dimmed after image.
  const difference = (after, mask, v) =>
    `<figure><a href="${mask}" class="over"><img src="${after}" loading="lazy" style="height:${height(v)}px;opacity:0.3"><img src="${mask}" loading="lazy" style="height:${height(v)}px"></a><figcaption>difference: ${v.pixels} pixels</figcaption></figure>`;
  const sections = touched(summary).map((s) => {
    const flag = s.listed ? '' : ' <span class="flag">changed but not listed</span>';
    const word = { changed: '', added: ' <span class="tag">new</span>', removed: ' <span class="tag">gone</span>' }[s.status];
    const rows = s.views.map((v) => {
      const f = (kind) => picture(summary, s.name, v.id, kind);
      const shots =
        s.status === 'added' ? figure(f('after'), 'after', v)
        : s.status === 'removed' ? figure(f('before'), 'before', v)
        : figure(f('before'), 'before', v) + figure(f('after'), 'after', v) + (v.diff ? difference(f('after'), f('diff'), v) : '');
      return `<h3>${esc(v.label)}</h3><div class="shots">${shots}</div>`;
    });
    const same = s.status === 'changed' && s.views.length < summary.views ? `<p>The other ${summary.views - s.views.length} views are unchanged.</p>` : '';
    return `<section id="${esc(s.name)}"><h2><code>${esc(s.name)}</code>${word}${flag}</h2><p>${esc(s.about)}</p>${rows.join('')}${same}</section>`;
  });
  const same = summary.screens.filter((s) => s.status === 'same');
  const warn = notListed.length
    ? `<p class="flag">Changed but not in the pull request's <b>Screens</b> list: ${notListed.map((s) => `<a href="#${esc(s.name)}"><code>${esc(s.name)}</code></a>`).join(', ')}.</p>`
    : '';
  const quiet = listedSame(summary).length ? `<p>Listed but unchanged: ${listedSame(summary).map((n) => `<code>${esc(n)}</code>`).join(', ')}.</p>` : '';
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Snakes screens: before and after</title>
<style>body{margin:0;padding:16px;background:#0b0e13;color:#e8edf2;font:15px system-ui,sans-serif}h1{margin:0 0 4px}a{color:#8cc8ff}
h2{margin:32px 0 2px;font-size:19px}h3{margin:14px 0 6px;font-size:14px;color:#9aa6b2;font-weight:600}p{margin:0 0 10px;color:#9aa6b2}
.shots{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px}figure{margin:0;flex:none}img{display:block;border:1px solid #2a3442;border-radius:6px}
figcaption{font-size:12px;color:#9aa6b2;margin-top:4px}.flag{color:#ffb454;font-weight:600}.tag{font-size:13px;color:#8cc8ff;margin-left:6px}
h2 .flag{font-size:13px;margin-left:8px}.over{position:relative;display:block}.over img+img{position:absolute;top:0;left:0;border-color:transparent}details{margin-top:32px}summary{cursor:pointer;color:#9aa6b2}</style>
<h1>Snakes screens: before and after</h1>
<p>Before: ${esc(summary.before)} &middot; after: ${esc(summary.after)} &middot; Chromium, so for layout: check anything close on a real iPad or phone. Tap a shot for full size.</p>
${warn}${quiet}${sections.length ? sections.join('\n') : '<p>No screen changed.</p>'}
<details><summary>${same.length} unchanged</summary><p>${same.map((s) => `<code>${esc(s.name)}</code>`).join(', ')}</p></details>
`;
}

function comment() {
  const summary = JSON.parse(readFileSync(required('--summary'), 'utf8'));
  const pageUrl = required('--page');
  const play = required('--play');
  const changed = touched(summary);
  const notListed = unlisted(summary);
  const count = (st) => changed.filter((s) => s.status === st).length;
  const parts = [`${count('changed')} changed`];
  if (count('added')) parts.push(`${count('added')} new`);
  if (count('removed')) parts.push(`${count('removed')} gone`);
  const lines = [];
  if (!changed.length) {
    lines.push(`**Screens:** none changed, of ${summary.screens.length} ([all screens](${pageUrl})).`);
  } else {
    lines.push(`**Screens:** ${parts.join(', ')}, of ${summary.screens.length}: [before and after](${pageUrl}).`);
  }
  if (notListed.length) {
    lines.push('', `> [!WARNING]`, `> Changed but not in this pull request's **Screens** list: ${notListed.map((s) => `\`${s.name}\``).join(', ')}. Explain or fix each before handing it to the owner.`);
  }
  if (listedSame(summary).length) lines.push('', `Listed but unchanged: ${listedSame(summary).map((n) => `\`${n}\``).join(', ')}.`);
  if (!changed.length) return console.log(lines.join('\n'));

  // Inline: the screens not listed first, then the rest, in the order screenshow.js gives them.
  const shown = [...notListed, ...changed.filter((s) => s.listed)].slice(0, INLINE);
  const img = (s, v, kind) => {
    const width = v.h > v.w ? 200 : 280;
    return `<a href="${pageUrl}#${s.name}"><img src="${pageUrl}${picture(summary, s.name, v.id, kind)}" width="${width}" alt="${s.name}, ${kind}"></a>`;
  };
  lines.push('', '| Screen | Before | After |', '| --- | --- | --- |');
  for (const s of shown) {
    const v = s.views.find((x) => x.id === INLINE_VIEW) ?? s.views[0];
    const note = [s.status === 'added' ? 'new' : s.status === 'removed' ? 'gone' : '', s.listed ? '' : '⚠️ not listed'].filter(Boolean).join(', ');
    const label = `\`${s.name}\`<br>${v.label}${note ? `<br>${note}` : ''}`;
    lines.push(`| ${label} | ${s.status === 'added' ? 'new' : img(s, v, 'before')} | ${s.status === 'removed' ? 'gone' : img(s, v, 'after')} |`);
  }
  lines.push('', 'Each changed screen, on the before/after page and on the iPad:', '');
  for (const s of changed) {
    const views = s.status === 'changed' ? `${s.views.length} of ${summary.views} views` : s.status === 'added' ? 'new' : 'gone';
    const ipad = s.status === 'removed' ? '' : ` · [on the iPad](${play}?screen=${s.name})`;
    lines.push(`- \`${s.name}\`${s.listed ? '' : ' ⚠️'}: ${views} · [before and after](${pageUrl}#${s.name})${ipad}`);
  }
  console.log(lines.join('\n'));
}

if (command === 'compare') compare();
else if (command === 'comment') comment();
else usage();
