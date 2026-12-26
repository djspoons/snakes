// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Skin checker (spec 12): the real Skins pass every rule, and for each rule a Skin that breaks it fails that rule
// and no other. Each broken Skin is a real one with one thing wrong, made here so that it never ships.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkSkin } from '../scripts/skin-check/check.js';
import { readSkin, readSeams, skinNames, SKINS } from '../scripts/skin-check/read.js';
import { BODY_W, BODY_H, HEAD_N, PATTERN_U } from '../src/app/skins.js';
import { ARENA_TINT } from '../src/logic/rules.js';

const read = (name) => readSkin(SKINS + name);
const seams = readSeams();
const fails = (it, list = seams) => checkSkin(it, list).filter((r) => !r.pass).map((r) => r.rule);

// A real Skin with some of its colours, Parts or pictures changed. `paint(x, y, was)` gives a pixel's new grey.
function changed(name, { colors, parts, body, head }) {
  const it = read(name);
  const paint = (grey, w, f) => (f ? grey.map((was, i) => f(i % w, Math.floor(i / w), was)) : grey);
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

  test('rule 11: ears of another colour, on a seam that isn\'t fixed', () => {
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
    // two scales a repeat, so there is no even spacing to judge; the second runs off the end
    const scales = (x, y, was) => {
      if (y < 80 || y >= 176) return was;
      return [200, 480].some((at) => x >= at + (y - 80) / 2 && x < at + (y - 80) / 2 + 12) ? 255 : 0;
    };
    assert.deepEqual(fails(changed('tiger', { body: scales })), [12]);
  });

  test('rule 13: a back nearly as dark as the floors', () => {
    assert.deepEqual(fails(changed('tiger', { colors: { back: fixed(ARENA_TINT.giant + 0x202020) } })), [13]);
  });

  // most of one half of the Snake in the pattern colour, nearly as dark as the floors; it starts clear of the collar
  const darkBlock = (from, to) => (x, y) => (y >= from && y < to && x >= 150 && x < 480 ? 255 : 0);
  test('rule 13: one dark side, with the other bright', () => {
    assert.deepEqual(fails(changed('plain', { colors: { bellyPattern: fixed(ARENA_TINT.giant + 0x202020) }, body: darkBlock(BODY_H / 2, 200) })), [13]);
  });
  test('rule 13: one dark half of the back, with the other bright', () => {
    assert.deepEqual(fails(changed('plain', { colors: { backPattern: fixed(ARENA_TINT.giant + 0x202020) }, body: darkBlock(4, 56) })), [13]);
  });

  test('rule 14: a Part that isn\'t in the Parts library', () => {
    assert.deepEqual(fails(changed('tiger', { parts: (p) => [...p, { id: 'wings' }] })), [14]);
  });

  // a stripe down the whole body is let through only if it looks the same wherever the collar cuts it
  test('rule 15: a stripe down the body that is wide in one half of the repeat and narrow in the other', () => {
    const steps = (x, y, was) => { const d = Math.min(y, BODY_H - 1 - y); return d < 56 ? (d < (x < BODY_W / 2 ? 12 : 30) ? 255 : 0) : was; };
    assert.deepEqual(fails(changed('wolf', { body: steps, head: () => 0 })), [15]);
  });
  test('rule 10: a stripe down the body that stops at the head', () => {
    assert.deepEqual(fails(changed('wolf', { head: () => 0 })), [10]);
  });

  test('rule 15: a stripe with bands joined to it, which the collar has to cut', () => {
    assert.deepEqual(fails(changed('plain', { body: (x, y, was) => (y < 6 || y >= BODY_H - 6 ? 255 : was) })), [15]);
  });
});
