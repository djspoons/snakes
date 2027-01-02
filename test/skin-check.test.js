// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Skin checker (spec 12): the real Skins pass every rule, and for each rule a Skin that breaks it fails that rule
// and no other. Each broken Skin is a real one with one thing wrong, made here so that it never ships.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkSkin } from '../scripts/skin-check/check.js';
import { readSkin, readSeams, skinNames, SKINS } from '../scripts/skin-check/read.js';
import { BODY_W, BODY_H, HEAD_N, PATTERN_U, BELLY_HALF } from '../src/app/skins.js';
import { ARENA_TINT } from '../src/logic/rules.js';

const read = (name) => readSkin(SKINS + name);
const seams = readSeams();
const fails = (it, list = seams) => checkSkin(it, list).filter((r) => !r.pass).map((r) => r.rule);

// A real Skin with some of its colors, Parts or pictures changed. `body` and `head` are
// `(x, y, was)` giving a pixel's new gray in the first layer, or a list of them, one a layer.
function changed(name, { colors, parts, body, head }) {
  const it = read(name);
  const paint = (layers, w, fs) => {
    if (!fs) return layers;
    return [fs].flat().map((f, j) => (layers[j] ?? new Uint8Array(layers[0].length)).map((was, i) => f(i % w, Math.floor(i / w), was)));
  };
  return {
    skin: { ...it.skin, colors: { ...it.skin.colors, ...colors }, parts: parts ? parts(it.skin.parts) : it.skin.parts },
    body: paint(it.body, BODY_W, body), head: paint(it.head, HEAD_N, head),
  };
}
const fixed = (c) => ({ fixed: '#' + c.toString(16).padStart(6, '0') });
const headX = (u) => ((u - PATTERN_U[0]) / (PATTERN_U[1] - PATTERN_U[0])) * HEAD_N;

describe('the real Skins pass (spec 12)', () => {
  for (const name of skinNames()) test(name, () => assert.deepEqual(checkSkin(read(name), seams).filter((r) => !r.pass), []));
});

test('Shark\'s fin and Fire\'s spikes pass on a Skin that picks them: their seams on the spine are fixed (spec 8.2, 12)', () => {
  for (const id of ['dorsal-fin', 'spikes']) assert.deepEqual(fails(changed('plain', { parts: (p) => [...p, { id }] })), [], id);
});

test('rule 10 judges only the pixels drawn on the head (spec 12)', () => {
  // white behind the head's back edge, and beside it where the head has rounded off; Tiger's snout makes a longer head
  for (const [name, back] of [['plain', -1.21], ['tiger', -1.27]]) {
    const off = (x, y) => x < headX(back) || (x < headX(back + 0.1) && Math.abs(y + 0.5 - HEAD_N / 2) > 0.32 * HEAD_N);
    assert.deepEqual(fails(changed(name, { head: (x, y, was) => (off(x, y) ? 255 : was) })), [], name);
  }
});

describe('a Skin that breaks one rule fails that rule alone (spec 12)', () => {
  test('rule 10: head stripes that reach back into the head-neck band', () => {
    const it = changed('tiger', { head: (x, y, was) => (x < headX(-0.55) && x > headX(-0.9) && y > 110 && y < 146 ? 255 : was) });
    assert.deepEqual(fails(it), [10]);
  });

  test('rule 10: head stripes that match the neck\'s at the largest size alone', () => {
    // with a longer band, the large neck reaches the first body stripe and the small one doesn't
    const longer = { ...seams, sliding: { ...seams.sliding, 'head-neck': { ...seams.sliding['head-neck'], neck: 2 } } };
    const first = (x, y) => (y >= 4 && y < 56 && x >= 180 && x < 240 ? 255 : 0);
    const it = changed('plain', { body: first, head: (x, y, was) => (x < headX(-0.55) && y > 110 && y < 146 ? 255 : was) });
    assert.deepEqual(fails(it, longer), [10]);
  });

  test('rule 11: ears of another color, on a seam that isn\'t fixed', () => {
    const sliding = { ...seams, fixed: seams.fixed.filter((id) => id !== 'round-ears') };
    assert.deepEqual(fails(read('tiger'), sliding), [11]);
  });

  test('rule 12: belly scales that come unevenly where the pattern repeats', () => {
    // a scale every 60 pixels: the last is 32 from the first of the next repeat
    const belly = (y) => y >= 80 && y < 176;
    assert.deepEqual(fails(changed('plain', { body: (x, y, was) => (belly(y) ? (x % 60 < 3 ? 255 : 0) : was) })), [12]);
  });
  test('rule 12: slanted stripes cut off at the picture\'s end, not drawn on from its start', () => {
    // four stripes a repeat, slanting back from the spine; the last runs off the end
    const stripes = (x, y, was) => {
      const fromSpine = Math.min(y, BODY_H - 1 - y);
      if (fromSpine >= 56) return was;
      return [60, 188, 316, 444].some((at) => x >= at + fromSpine && x < at + fromSpine + 30) ? 255 : 0;
    };
    assert.deepEqual(fails(changed('plain', { body: stripes })), [12]);
  });

  test('rule 12: a slanted belly scale cut off at the picture\'s end', () => {
    // two scales a repeat, so there is no even spacing to judge; the second runs off the end. They fill the whole belly,
    // so the Skin's own belly scales can't even the join out
    const belly = (y) => Math.abs((y + 0.5) / BODY_H - 0.5) < BELLY_HALF;
    const scales = (x, y, was) => {
      if (!belly(y)) return was;
      return [200, 480].some((at) => x >= at + (y - 57) / 2 && x < at + (y - 57) / 2 + 12) ? 255 : 0;
    };
    assert.deepEqual(fails(changed('tiger', { body: scales })), [12]);
  });

  test('rule 13: a back nearly as dark as the floors', () => {
    assert.deepEqual(fails(changed('tiger', { colors: { back: fixed(ARENA_TINT.giant + 0x202020) } })), [13]);
  });

  // most of one half of the Snake in the pattern color, nearly as dark as the floors; it starts clear of the collar
  const darkBlock = (from, to) => (x, y) => (y >= from && y < to && x >= 150 && x < 480 ? 255 : 0);
  test('rule 13: one dark side, with the other bright', () => {
    assert.deepEqual(fails(changed('plain', { colors: { bellyPattern: fixed(ARENA_TINT.giant + 0x202020) }, body: darkBlock(BODY_H / 2, 200) })), [13]);
  });
  test('rule 13: one dark half of the back, with the other bright', () => {
    assert.deepEqual(fails(changed('plain', { colors: { backPattern: fixed(ARENA_TINT.giant + 0x202020) }, body: darkBlock(4, 56) })), [13]);
  });

  // ---- with several pattern colors
  const RED = { fixed: '#e02020' }, was = (x, y, w) => w;
  const plainWith = (more) => ({ backPattern: [read('plain').skin.colors.backPattern, ...more] });
  const rimStripe = (x, y) => (x < headX(-0.55) && y > 110 && y < 146 ? 255 : 0);

  test('rule 10: a second pattern color that reaches back into the head-neck band', () => {
    assert.deepEqual(fails(changed('plain', { colors: plainWith([RED]), head: [was, rimStripe] })), [10]);
  });
  test('rule 10: a head with pattern colors of its own, one of them at the back rim', () => {
    const it = (c) => changed('plain', { colors: { headPattern: c }, head: rimStripe });
    assert.deepEqual(fails(it(RED)), [10]);
    assert.deepEqual(fails(it(read('plain').skin.colors.back)), [], 'the back\'s own color matches the neck');
  });

  test('rule 12: a stripe that changes color where the pattern repeats', () => {
    // four slanted stripes a repeat; the last runs over the end, and goes on from the start in `over`'s layer
    const stripes = (ends) => (x, y) => {
      const d = Math.min(y, BODY_H - 1 - y), inside = (at) => at >= 0 && at < 30;
      if (d >= 56) return 0;
      return ([60, 188, 316, 444].some((at) => inside(x - at - d)) && ends !== 'over') || (inside(x + BODY_W - 444 - d) && ends !== 'cut') ? 255 : 0;
    };
    const belly = (x, y, w) => (y >= 57 && y < 199 ? w : 0);
    const it = (fs) => changed('plain', { colors: plainWith([RED]), body: fs });
    assert.deepEqual(fails(it([(x, y, w) => stripes('cut')(x, y) || belly(x, y, w), stripes('over')])), [12]);
    assert.deepEqual(fails(it([(x, y, w) => stripes('whole')(x, y) || belly(x, y, w), () => 0])), [], 'in one color it joins');
  });

  test('rule 13: two dark colors that cover most of one half of the back between them', () => {
    const dark = fixed(ARENA_TINT.giant + 0x202020), darker = fixed(ARENA_TINT.giant + 0x101010);
    const block = (from, to) => (x, y) => (y >= 4 && y < 56 && x >= from && x < to ? 255 : 0);
    assert.deepEqual(fails(changed('plain', { colors: { backPattern: [dark, darker] }, body: [block(150, 315), block(315, 480)] })), [13]);
  });

  test('a layer that its region has no color for', () => {
    const second = (x, y) => (y < 20 && x >= 200 && x < 230 ? 255 : 0);
    assert.deepEqual(fails(changed('plain', { body: [was, second] })), ['layers']);
    const none = read('plain');
    delete none.skin.colors.backPattern;
    assert.deepEqual(fails(none), ['layers'], 'nor when skin.json leaves the pattern color out');
  });

  test('rule 14: a Part that isn\'t in the Parts library', () => {
    assert.deepEqual(fails(changed('tiger', { parts: (p) => [...p, { id: 'wings' }] })), [14]);
  });

  // only a stripe down the whole body runs on under the collar to the head (spec 8.2, issue 326): one that isn't quite
  // one is cut off at the collar, so a head that carries it on fails rule 10, and a plain head passes
  test('rule 10: a stripe that isn\'t one down the whole body is cut off at the collar, where the head carries it on', () => {
    const cases = {
      'separate pieces drawn inside it': { colors: { backPattern: [{ fixed: 'ink' }, RED] }, body: [was, (x, y) => (Math.min(y, BODY_H - 1 - y) < 6 && x % 128 >= 40 && x % 128 < 80 ? 255 : 0)] },
      'wide in one half of the repeat and narrow in the other': { body: (x, y, w) => { const d = Math.min(y, BODY_H - 1 - y); return d < 56 ? (d < (x < BODY_W / 2 ? 12 : 30) ? 255 : 0) : w; } },
    };
    for (const [name, change] of Object.entries(cases)) {
      assert.deepEqual(fails(changed('wolf', change)), [10], name);
      assert.deepEqual(fails(changed('wolf', { ...change, head: () => 0 })), [], `${name}, with a plain head`);
    }
  });
  test('rule 10: a stripe down the body that stops at the head', () => {
    assert.deepEqual(fails(changed('wolf', { head: () => 0 })), [10]);
  });
});

test('a Pattern piece that reaches under the collar is cut off there, and breaks no rule (spec 8.2, issue 326)', () => {
  // Plain's bands joined into one piece by a stripe down the spine: it begins under every collar and runs on behind it
  assert.deepEqual(fails(changed('plain', { body: (x, y, was) => (y < 6 || y >= BODY_H - 6 ? 255 : was) })), []);
});
