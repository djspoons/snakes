// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Skins (spec 8.2): each Skin's folder, its colors, and the front map the build works out from its body pattern.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PNG } from 'pngjs';
import { PART_IDS, PART_NAMES, TAIL_END_IDS, BACK_PART_IDS, BACK_FROM, BACK_REACH, HEAD_DRAWN, headModel, partFaults, tailEnd, tailTaper, backPart, backPieces } from '../src/app/mesh3d.js';
import { radiusFor, bodyLength, HEAD_SCALE } from '../src/logic/rules.js';
import { skinColors, frontMap, layersOf, INK, PERIOD, FRONT_PAD, BELLY_HALF, BODY_W, BODY_H, HEAD_N, FRONT_MARGIN, NO_PIECE } from '../src/app/skins.js';

const root = new URL('../skins/', import.meta.url);
const names = readdirSync(root);
const json = (name) => JSON.parse(readFileSync(new URL(`${name}/skin.json`, root), 'utf8'));
const picture = (name, file) => PNG.sync.read(readFileSync(new URL(`${name}/${file}`, root)));
const gray = (png) => Uint8Array.from({ length: png.width * png.height }, (_, i) => png.data[i * 4]);

const FINE_LINE = 4; // pixels: the thickest a fine line may be, where two cross (spec 8.2)

describe('Skin folders (spec 8.2)', () => {
  test('there is a Plain Skin', () => assert.ok(names.includes('plain')));
  for (const name of names) {
    test(`${name}: skin.json, a 512 × 256 body pattern and a 256 × 256 head pattern, with crisp edges`, () => {
      const skin = json(name);
      assert.equal(skin.name, name);
      for (const c of ['back', 'backPattern', 'belly', 'bellyPattern', 'eye', 'iris', 'pupil', 'nose']) assert.ok(skin.colors[c], `color ${c}`);
      assert.ok(skin.parts.length > 0);
      for (const { id } of skin.parts) assert.ok(PART_IDS.includes(id), `Part ${id} is in the Parts library`);
      for (const [file, w, h] of [['body.png', BODY_W, BODY_H], ['head.png', HEAD_N, HEAD_N]]) {
        const png = picture(name, file);
        assert.equal(png.width, w, file);
        assert.equal(png.height, h, file);
        // each layer fully on or off, but for up to 2 pixels of smoothing: no run of gray is longer both ways
        // (a layer of nothing but fine lines may be gray: they may be drawn faint)
        for (const l of layersOf(png.data)) {
          const at = (x, y) => l[(y % h) * w + (x % w)];
          const block = (n, on) => { // the first n × n block of pixels that are all `on`
            const side = [...Array(n).keys()];
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (side.every((dy) => side.every((dx) => on(at(x + dx, y + dy))))) return `(${x}, ${y})`;
            return null;
          };
          const fineLines = block(FINE_LINE + 1, (v) => v > 0) === null;
          const soft = block(3, (v) => v > 0 && v < 255);
          assert.ok(fineLines || soft === null, `${file}: soft shading at ${soft}`);
        }
      }
    });
  }
});

describe('Plain (spec 8.2)', () => {
  const plain = json('plain');
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  for (const color of [0xffcc33, 0x3a7bd5, 0x000000]) {
    test(`its colors from the Snake's own (#${color.toString(16).padStart(6, '0')})`, () => {
      const own = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
      const c = skinColors(plain, color);
      const white = [255, 255, 255];
      assert.deepEqual(c.back, own);
      assert.deepEqual(c.backPattern, [mix(own, white, 0.28)]); // banded with the color mixed 28% with white
      assert.deepEqual(c.belly, mix(own, white, 0.45)); // the color mixed 45% with white
      assert.deepEqual(c.bellyPattern, [mix(mix(own, white, 0.45), INK, 0.55)]); // thin ink scales
      assert.deepEqual(c.pupil, INK);
    });
  }

  test('its body pattern: back bands every 34 units, 23 belly scales to a repeat', () => {
    const g = gray(picture('plain', 'body.png'));
    const U = BODY_W / PERIOD;
    const backRow = 10, bellyRow = BODY_H / 2;
    const on = (x, y) => g[y * BODY_W + Math.floor(x * U)] > 127;
    for (const x of [10, 40, 80, 120]) assert.equal(on(x, backRow), Math.floor(x / 34) % 2 === 1, `back at ${x}`);
    let scales = 0;
    for (let px = 0; px < BODY_W; px++) if (g[bellyRow * BODY_W + px] > 127 && !(g[bellyRow * BODY_W + px - 1] > 127)) scales++;
    assert.equal(scales, 23);
  });
});

describe('Tiger (spec 8.2)', () => {
  const tiger = json('tiger');
  test('its colors are fixed, whatever the Snake\'s color', () => {
    const c = skinColors(tiger, 0x3a7bd5);
    assert.deepEqual(skinColors(tiger, 0xffcc33), c);
    assert.deepEqual(c.back, [0xd6, 0x22, 0x1e]); // red
    assert.deepEqual(c.belly, [0xf2, 0xa0, 0x28]); // orange
    assert.deepEqual(c.backPattern, [INK]); // ink-black stripes
    assert.deepEqual(c.iris, [0xf5, 0x96, 0x1e]); // orange
  });

  test('its body pattern: 10 belly scales to a repeat, and 8 back stripes up from each flank (with 2 more on the spine alone, 18 in all)', () => {
    const g = gray(picture('tiger', 'body.png'));
    const runs = (y) => { let n = 0; for (let x = 0; x < BODY_W; x++) if (g[y * BODY_W + x] > 127 && !(g[y * BODY_W + ((x + BODY_W - 1) % BODY_W)] > 127)) n++; return n; };
    assert.equal(runs(BODY_H / 2), 10);
    // a flank's stripes start at its belly edge: just above and just below the belly, taking turns
    const edge = Math.floor((0.5 - BELLY_HALF) * BODY_H) - 2;
    assert.equal(runs(edge), 8);
    assert.equal(runs(BODY_H - 1 - edge), 8);
  });

  test('its head pattern is blank behind the head-neck band (u < -0.55)', () => {
    const g = gray(picture('tiger', 'head.png'));
    const x0 = Math.floor(((-0.55 - -1.3) / 2.8) * HEAD_N) - 1;
    for (let y = 0; y < HEAD_N; y++) for (let x = 0; x < x0; x++) assert.equal(g[y * HEAD_N + x], 0, `(${x}, ${y})`);
    assert.ok(g.some((v) => v > 127), 'and has a pattern');
  });
});

describe('Wolf (spec 8.2)', () => {
  test('its colors are fixed, whatever the Snake\'s color', () => {
    assert.deepEqual(skinColors(json('wolf'), 0xffcc33), skinColors(json('wolf'), 0x3a7bd5));
  });

  test('its stripe runs the whole body, and on over the back of the head to a point', () => {
    const body = gray(picture('wolf', 'body.png')), head = gray(picture('wolf', 'head.png'));
    for (let x = 0; x < BODY_W; x++) for (const y of [0, BODY_H - 1]) assert.ok(body[y * BODY_W + x] > 127, `the spine at ${x}`);
    const width = (u) => { const x = Math.floor(((u + 1.3) / 2.8) * HEAD_N); let n = 0; for (let y = 0; y < HEAD_N; y++) if (head[y * HEAD_N + x] > 127) n++; return n; };
    assert.ok(width(-0.9) > width(-0.5) && width(-0.5) > 0, 'narrowing forward');
    assert.equal(width(0), 0, 'and gone before the eyes');
  });
});

describe('Cute (spec 8.2)', () => {
  test('its hearts take turns down the spine, salmon and magenta, each whole in an ink outline', () => {
    const png = picture('cute', 'body.png'), [ink, ...fills] = layersOf(png.data);
    const seen = [];
    for (let x = 0; x < BODY_W; x++) {
      const j = fills.findIndex((l) => l[x] > 127); // along the spine
      if (j >= 0 && seen.at(-1)?.end === x - 1 && seen.at(-1).j === j) seen.at(-1).end = x;
      else if (j >= 0) { assert.ok(ink[x - 1] > 127, `ink before the fill at ${x}`); seen.push({ j, end: x }); }
    }
    assert.ok(seen.length >= 2 && seen.length % 2 === 0, 'so the turns go on over the repeat\'s end');
    seen.forEach(({ j }, i) => assert.equal(j, (seen[0].j + i) % 2, `heart ${i}`));
  });
  test('its hearts come to a point between the lobes, down the spine and on the head', () => {
    // A notch filled in square shows as the same first column of the fill for several rows; a point narrows by a
    // pixel or more every row out from it. Two rows out, a point has moved at least two pixels toward the lobes.
    const notch = (fill, w, rows, from, to) => rows.map((y) => { for (let x = from; x < to; x++) if (fill[y * w + x] > 127) return x; return Infinity; });
    const body = picture('cute', 'body.png'), [, ...bodyFills] = layersOf(body.data);
    const fill = bodyFills[0].map((v, i) => Math.max(v, bodyFills[1][i]));
    const P = BODY_W / 8; // the hearts' spacing along the spine
    for (let x = 1; x < BODY_W; x++) {
      if (!(fill[x] > 127 && !(fill[x - 1] > 127))) continue; // where a heart's fill starts on the spine
      const [at, out] = notch(fill, BODY_W, [0, 2], Math.max(0, x - P / 2), x + 1);
      assert.ok(out <= at - 2, `the heart at ${x} on the back: ${at} on the spine, ${out} two rows out`);
    }
    const head = picture('cute', 'head.png'), [, , headFill] = layersOf(head.data);
    const rows = [...Array(HEAD_N).keys()], first = notch(headFill, HEAD_N, rows, 0, HEAD_N);
    const deepest = rows.filter((y) => first[y] < Infinity).reduce((a, y) => (first[y] > first[a] ? y : a));
    for (const y of [deepest - 2, deepest + 2]) assert.ok(first[y] <= first[deepest] - 2, `the head's heart two rows from its notch`);
  });
});

describe('Mountain Kingsnake (spec 8.2, issue 308)', () => {
  const body = () => layersOf(picture('mtn', 'body.png').data);
  const row = (layer, y) => layer.subarray(y * BODY_W, (y + 1) * BODY_W);
  test('its colors are fixed, whatever the Snake\'s color', () => {
    assert.deepEqual(skinColors(json('mtn'), 0xffcc33), skinColors(json('mtn'), 0x3a7bd5));
  });

  test('four red patches a side to a repeat, one pair of them joined over the spine', () => {
    const [, red] = body();
    const patches = (y) => { const r = row(red, y); let n = 0; for (let x = 0; x < BODY_W; x++) if (r[x] > 127 && !(r[(x + BODY_W - 1) % BODY_W] > 127)) n++; return n; };
    for (const y of [BODY_H / 4, (BODY_H * 3) / 4]) assert.equal(patches(y), 4, `row ${y}, half way down a side`);
    assert.equal(patches(0), 1, 'on the spine');
  });

  test('its scale lines are gone at the spine and strongest under the body', () => {
    const [, , lines] = body();
    const strongest = (y) => Math.max(...row(lines, y));
    const [spine, side, under] = [0, BODY_H / 8, BODY_H / 2].map(strongest);
    assert.equal(spine, 0);
    assert.ok(spine < side && side < under, `${spine}, ${side}, ${under}`);
  });

  test('its head is red round the eyes, with black before and behind, and yellow at the back', () => {
    const [black, red] = layersOf(picture('mtn', 'head.png').data);
    const color = (u, v) => { // u forward and v to the right, in head radii
      const i = Math.floor(((v + 1.1) / 2.2) * HEAD_N) * HEAD_N + Math.floor(((u + 1.3) / 2.8) * HEAD_N);
      return red[i] > 127 ? 'red' : black[i] > 127 ? 'black' : 'yellow';
    };
    const middle = [];
    for (let u = -1.2; u < 1.3; u += 0.02) if (middle.at(-1) !== color(u, 0)) middle.push(color(u, 0));
    assert.deepEqual(middle, ['yellow', 'black', 'red', 'black']);
    for (const v of [-0.6, 0.6]) assert.equal(color(0.33, v), 'red', 'at an eye');
  });
});

describe('Frisco Garter (spec 8.2)', () => {
  const layers = () => layersOf(picture('frisco', 'body.png').data);
  const row = (layer, y) => layer.subarray(y * BODY_W, (y + 1) * BODY_W);
  const patches = (layer, y) => { const r = row(layer, y); let n = 0; for (let x = 0; x < BODY_W; x++) if (r[x] > 127 && !(r[(x + BODY_W - 1) % BODY_W] > 127)) n++; return n; };
  test('its colors are fixed, whatever the Snake\'s color', () => {
    assert.deepEqual(skinColors(json('frisco'), 0xffcc33), skinColors(json('frisco'), 0x3a7bd5));
  });

  test('a blue stripe down the spine, then black, then blue down each side, all the way along', () => {
    const [blue, red] = layers();
    const kind = (x, y) => (row(red, y)[x] > 127 ? 'red' : row(blue, y)[x] > 127 ? 'blue' : 'black'); // red patches lie in the black
    for (const [spine, side] of [[0, 1], [BODY_H - 1, -1]]) {
      for (let x = 0; x < BODY_W; x += 8) {
        const seen = [];
        for (let d = 0; d < 56; d++) { const k = kind(x, spine + side * d).replace('red', 'black'); if (seen.at(-1) !== k) seen.push(k); }
        assert.deepEqual(seen, ['blue', 'black', 'blue'], `column ${x}, ${side > 0 ? 'one' : 'the other'} side`);
      }
    }
  });

  test('6 red patches a side to a repeat, on the black, none on the belly', () => {
    const [blue, red] = layers();
    // the red patches, each a joined patch of red, wrapping round the repeat's end
    const seen = new Uint8Array(red.length), count = [0, 0];
    for (let s = 0; s < red.length; s++) {
      if (seen[s] || !(red[s] > 127)) continue;
      count[Math.floor(s / BODY_W) < BODY_H / 2 ? 0 : 1]++;
      const stack = [s]; seen[s] = 1;
      while (stack.length) {
        const p = stack.pop(), x = p % BODY_W, y = (p - x) / BODY_W;
        for (const [nx, ny] of [[(x + 1) % BODY_W, y], [(x + BODY_W - 1) % BODY_W, y], [x, y + 1], [x, y - 1]]) {
          const q = ny * BODY_W + nx;
          if (ny >= 0 && ny < BODY_H && !seen[q] && red[q] > 127) { seen[q] = 1; stack.push(q); }
        }
      }
    }
    assert.deepEqual(count, [6, 6]);
    for (let y = 0; y < BODY_H; y++) if (Math.abs((y + 0.5) / BODY_H - 0.5) < BELLY_HALF) assert.equal(patches(red, y), 0, `belly row ${y}`);
    const touching = [...red.keys()].filter((i) => red[i] && [1, -1, BODY_W, -BODY_W].some((d) => blue[(i + d + blue.length) % blue.length]));
    assert.equal(touching.length, 0, 'red never touches the blue');
  });

  test('its color edges step along the scales', () => {
    const [blue] = layers();
    const edgeRow = (x) => { for (let y = 1; y < BODY_H / 4; y++) if (!(row(blue, y)[x] > 127)) return y; return -1; };
    const heights = new Set(Array.from({ length: BODY_W }, (_, x) => edgeRow(x)));
    assert.ok(heights.size >= 3, `the spine stripe's edge sits at ${[...heights].join(', ')}`);
  });

  test('its head is red ahead of the back rim, with the blue stripe and black at the back', () => {
    const [blue, red] = layersOf(picture('frisco', 'head.png').data);
    const color = (u, v) => {
      const i = Math.floor(((v + 1.1) / 2.2) * HEAD_N) * HEAD_N + Math.floor(((u + 1.3) / 2.8) * HEAD_N);
      return red[i] > 127 ? 'red' : blue[i] > 127 ? 'blue' : 'black';
    };
    assert.deepEqual([color(-1.0, 0), color(-1.0, 0.4), color(0.3, 0), color(0.3, 0.5)], ['blue', 'black', 'red', 'red']);
    assert.equal(color(0.3, 1.05), 'blue', 'the lips');
  });
});

describe('pattern colors (spec 8.2)', () => {
  const skin = (colors) => ({ colors: { back: { fixed: '#000000' }, backPattern: { fixed: '#111111' }, ...colors } });
  test('a head with no pattern colors of its own takes the back\'s', () => {
    assert.deepEqual(skinColors(skin(), 0).headPattern, [[17, 17, 17]]);
    assert.deepEqual(skinColors(skin({ headPattern: [{ fixed: '#222222' }, { fixed: '#333333' }] }), 0).headPattern, [[34, 34, 34], [51, 51, 51]]);
  });
  test('a greyscale picture has one layer, and a colored one has three', () => {
    assert.deepEqual(layersOf([9, 9, 9, 255, 0, 0, 0, 255]).map((l) => [...l]), [[9, 0]]);
    assert.deepEqual(layersOf([255, 0, 7, 255, 0, 0, 0, 255]).map((l) => [...l]), [[255, 0], [0, 0], [7, 0]]);
  });
});

describe('the front map (spec 8.2, rule 15)', () => {
  const U = BODY_W / PERIOD;
  const units = (b) => (b / 254) * (PERIOD + 2 * FRONT_PAD) - FRONT_PAD;
  const HALF_STEP = (PERIOD + 2 * FRONT_PAD) / 254 / 2 + 1e-9; // a byte's step, halved: how near a start can be stored
  // a body pattern with one rectangle on: x0..x1 in pixels, rows y0..y1
  const pattern = (pieces) => {
    const g = new Uint8Array(BODY_W * BODY_H);
    for (const [x0, x1, y0, y1] of pieces) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * BODY_W + ((x + BODY_W) % BODY_W)] = 255;
    return g;
  };
  const onePattern = (pieces) => [pattern(pieces)];
  const at = (f, x, y) => f[y * BODY_W + ((x + BODY_W) % BODY_W)];

  test('a stripe down the whole body has no front, so the collar never hides it; pieces beside it keep theirs', () => {
    const f = frontMap(onePattern([[0, BODY_W, 0, 12], [0, BODY_W, BODY_H - 12, BODY_H], [100, 140, 30, 40]]));
    for (const x of [0, 120, BODY_W - 1]) assert.equal(at(f, x, 5), NO_PIECE);
    assert.ok(Math.abs(units(at(f, 120, 35)) - 100 / U) <= HALF_STEP);
  });

  test('a stripe that widens past a ragged edge is a piece like any other', () => {
    const f = frontMap(onePattern([[0, BODY_W, 0, 12], [0, BODY_W, BODY_H - 12, BODY_H], [100, 200, 12, 30]]));
    assert.notEqual(at(f, 120, 5), NO_PIECE);
  });

  test('a stripe\'s ragged edge is up to 6 pixels on each side, not 12 on one', () => {
    const stripe = [[0, BODY_W, 0, 12], [0, BODY_W, BODY_H - 12, BODY_H]];
    const both = frontMap(onePattern([...stripe, [100, 140, 12, 18], [100, 140, BODY_H - 18, BODY_H - 12]]));
    assert.equal(at(both, 120, 5), NO_PIECE);
    for (const lump of [[100, 140, 12, 19], [100, 140, BODY_H - 19, BODY_H - 12]]) {
      assert.notEqual(at(frontMap(onePattern([...stripe, lump])), 120, 5), NO_PIECE);
    }
  });

  test('a piece is filled with where it begins along the body, and reaches 3 pixels past each side', () => {
    const f = frontMap(onePattern([[100, 140, 0, 20]]));
    const start = units(at(f, 120, 5));
    assert.ok(Math.abs(start - 100 / U) < HALF_STEP, `begins at ${start.toFixed(2)} units`);
    for (const x of [100 - FRONT_MARGIN, 139 + FRONT_MARGIN]) assert.equal(at(f, x, 5), at(f, 120, 5), `margin at ${x}`);
    for (const x of [100 - FRONT_MARGIN - 1, 140 + FRONT_MARGIN]) assert.equal(at(f, x, 5), NO_PIECE, `nothing at ${x}`);
    assert.equal(at(f, 120, 30), NO_PIECE, 'nor above or below it');
  });

  test('a piece that runs over the repeat\'s end begins before the repeat, on both sides of the end', () => {
    const f = frontMap(onePattern([[BODY_W - 20, BODY_W + 20, 0, 20]]));
    const start = (BODY_W - 20) / U - PERIOD;
    for (const x of [BODY_W - 10, 10]) assert.ok(Math.abs(units(at(f, x, 5)) - (x > BODY_W / 2 ? start + PERIOD : start)) < HALF_STEP, `at ${x}`);
  });

  test('a margin that runs over the repeat\'s end keeps where the piece begins, a repeat over', () => {
    // a piece ending 1 pixel before the end: its margin wraps to x 0..1, the next repeat's copy
    const f = frontMap(onePattern([[BODY_W - 21, BODY_W - 1, 0, 20]]));
    const start = (BODY_W - 21) / U;
    for (const x of [BODY_W - 2, BODY_W - 1]) assert.ok(Math.abs(units(at(f, x, 5)) - start) < HALF_STEP, `at ${x}`);
    for (const x of [0, 1]) assert.ok(Math.abs(units(at(f, x, 5)) - (start - PERIOD)) < HALF_STEP, `at ${x}, past the end`);
    // and a piece starting 1 pixel after the start: its margin wraps back to the last repeat's end
    const g = frontMap(onePattern([[1, 21, 0, 20]]));
    for (const x of [BODY_W - 2, BODY_W - 1]) assert.ok(Math.abs(units(at(g, x, 5)) - (1 / U + PERIOD)) < HALF_STEP, `at ${x}, before the start`);
  });

  test('the back and the belly are separate pieces, even where they touch', () => {
    const edge = Math.round((0.5 - BELLY_HALF) * BODY_H);
    // a back band from x 200, and a belly scale from x 220 touching it
    const f = frontMap(onePattern([[200, 300, 0, edge], [220, 224, edge, BODY_H / 2]]));
    assert.ok(Math.abs(units(at(f, 222, BODY_H / 2 - 2)) - 220 / U) < HALF_STEP, 'the scale begins where it does');
    assert.ok(Math.abs(units(at(f, 250, 2)) - 200 / U) < HALF_STEP, 'the band begins where it does');
  });

  test('a piece that runs over the spine, where the first and last rows meet, begins in one place on both sides of it', () => {
    const f = frontMap(onePattern([[100, 140, 0, 20], [110, 150, BODY_H - 20, BODY_H]]));
    for (const y of [5, BODY_H - 5]) assert.ok(Math.abs(units(at(f, 130, y)) - 100 / U) < HALF_STEP, `at row ${y}`);
  });

  test('pieces of different colors that touch begin in one place, where the first of them does', () => {
    const f = frontMap([pattern([[100, 140, 0, 20]]), pattern([[140, 180, 0, 20]])]);
    for (const x of [120, 160]) assert.ok(Math.abs(units(at(f, x, 5)) - 100 / U) < HALF_STEP, `at ${x}`);
  });

  test('a stripe of several colors has no front only if each of its layers is a stripe', () => {
    const stripe = (half) => pattern([[0, BODY_W, 0, half], [0, BODY_W, BODY_H - half, BODY_H]]);
    assert.equal(at(frontMap([stripe(12), stripe(6)]), 120, 3), NO_PIECE);
    assert.notEqual(at(frontMap([stripe(12), pattern([[100, 140, 0, 6]])]), 120, 3), NO_PIECE);
  });

  test('Plain: each back band begins at 34 or 102 units', () => {
    const f = frontMap([gray(picture('plain', 'body.png'))]);
    for (const [x, want] of [[50, 34], [120, 102]]) assert.ok(Math.abs(units(at(f, Math.floor(x * U), 5)) - want) < HALF_STEP, `band at ${x}`);
  });
});

describe('Eagle and Hummingbird (spec 8.2)', () => {
  for (const name of ['eagle', 'humm']) {
    test(`${name}: its colors are fixed, whatever the Snake's color`, () => {
      assert.deepEqual(skinColors(json(name), 0xffcc33), skinColors(json(name), 0x3a7bd5));
    });
  }
});

describe('head Parts (spec 8.2, issue 268)', () => {
  // every vertex of a Skin's head model as built, mouth shut, by which Part it is on (PART_NAMES)
  const vertices = (name, part) => {
    const m = headModel(json(name)), out = [];
    for (const g of m.groups) if (PART_NAMES[g.id] === part) for (let p = g.from; p < g.to; p++) out.push([m.P[p * 3], m.P[p * 3 + 1], m.P[p * 3 + 2]]);
    return out;
  };
  for (const [name, part] of [['eagle', 'crest'], ['humm', 'crest'], ['cute', 'ear']]) {
    test(`${name}: its ${part}s stand inside the head box, 1.6 head radii out and 1.3 up`, () => {
      const vs = vertices(name, part);
      assert.ok(vs.length > 0);
      assert.ok(Math.max(...vs.map(([u, v]) => Math.hypot(u, v))) <= 1.6);
      assert.ok(Math.max(...vs.map(([, , w]) => w)) <= 1.3);
    });
  }
  test('the needle reaches about 2.3 head radii out, past the head box, as drawn', () => {
    const m = headModel(json('humm'));
    let reach = 0;
    for (let p = 0; p < m.P.length / 3; p++) reach = Math.max(reach, m.P[p * 3]);
    assert.ok(Math.abs(reach - 2.3) < 0.05, `reaches ${reach.toFixed(2)}`);
  });
  test('a beak changes only the head ahead of the eyes: its back is every Snake\'s', () => {
    const back = (name) => {
      const m = headModel(json(name)), out = {};
      for (let p = 0; p < m.ID.length; p++) if (['upper head', 'lower jaw'].includes(PART_NAMES[m.ID[p]])) out[m.ID[p]] = Math.min(out[m.ID[p]] ?? 9, m.P[p * 3]);
      return out;
    };
    assert.deepEqual(Object.keys(back('plain')).map((id) => PART_NAMES[id]), ['upper head', 'lower jaw']);
    for (const name of ['eagle', 'humm']) for (const [id, u] of Object.entries(back(name))) assert.ok(Math.abs(u - back('plain')[id]) < 0.01, `${name}: the ${PART_NAMES[id]} reaches back to ${u.toFixed(2)}`);
  });
  test('a beak takes the Skin\'s beak color, which must be fixed', () => {
    const skin = { ...json('eagle'), name: 'test-own-beak' };
    skin.colors = { ...skin.colors, beak: { own: [['white', 0.5]] } };
    assert.throws(() => headModel(skin), /beak's color must be fixed/);
  });
});

describe('face choices (spec 8.2, issue 300)', () => {
  let made = 0;
  // a real Skin with some colors or Parts changed, under a name of its own (head models are kept by name)
  const like = (name, { colors = {}, parts } = {}) => {
    const skin = json(name);
    return { ...skin, name: `test-face-${made++}`, colors: { ...skin.colors, ...colors }, parts: parts ?? skin.parts };
  };
  // the vertices on one part (PART_NAMES): where each is, and its fixed color (0..255) or its color role
  const on = (skin, part) => {
    const m = headModel(skin), out = [];
    for (let p = 0; p < m.ID.length; p++) {
      if (PART_NAMES[m.ID[p]] !== part) continue;
      out.push({ at: [m.P[p * 3], m.P[p * 3 + 1], m.P[p * 3 + 2]], role: m.R[p], color: m.C.slice(p * 3, p * 3 + 3).map((c) => Math.round(c * 255)) });
    }
    return out;
  };
  const colors = (vs) => [...new Set(vs.filter((v) => !v.role).map((v) => v.color.join(',')))];
  const lavender = { fixed: '#c7a2ea' };

  test('the inside of the mouth is red unless the Skin sets its mouth color, which must be fixed', () => {
    const [red] = colors(on(json('plain'), 'mouth inside'));
    const [r, g, b] = red.split(',').map(Number);
    assert.ok(r > 100 && g < 40 && b < 60, `red: ${red}`);
    assert.deepEqual(colors(on(like('plain', { colors: { mouth: lavender } }), 'mouth inside')), ['199,162,234']);
    assert.deepEqual(colors(on(like('eagle', { colors: { mouth: lavender } }), 'mouth inside')), ['199,162,234'], 'with a beak too');
    assert.throws(() => headModel(like('plain', { colors: { mouth: { own: [] } } })), /mouth's color must be fixed/);
  });

  test('a glint is white unless the Skin sets its glint color, on every eye', () => {
    for (const eye of [{ id: 'eye' }, { id: 'eye', pupil: 1.8 }, { id: 'almond-eye' }, { id: 'almond-eye', pupil: 'dark' }, { id: 'cat-eye' }]) {
      const parts = [{ id: 'snout' }, eye];
      assert.deepEqual(colors(on(like('plain', { parts }), 'pupil')), ['255,255,255'], JSON.stringify(eye));
      assert.deepEqual(colors(on(like('plain', { parts, colors: { glint: lavender } }), 'pupil')), ['199,162,234'], JSON.stringify(eye));
    }
  });

  test('shark teeth: a row down from the upper head and a row up from the jaw, in the fangs\' color', () => {
    const skin = like('plain', { parts: [{ id: 'snout' }, { id: 'shark-teeth' }] });
    const upper = on(skin, 'fang'), lower = on(skin, 'lower tooth');
    assert.deepEqual(colors(upper), colors(on(json('plain'), 'fang')));
    assert.deepEqual(colors(lower), colors(on(json('plain'), 'fang')));
    // many small teeth: count the tips, the lowest points of the upper row and the highest of the lower
    const tips = (vs, sign) => new Set(vs.filter((v) => sign * v.at[2] >= Math.max(...vs.map((x) => sign * x.at[2])) - 0.01).map((v) => v.at.slice(0, 2).map((x) => x.toFixed(2)).join())).size;
    assert.ok(tips(upper, -1) >= 6 && tips(lower, 1) >= 6, `${tips(upper, -1)} and ${tips(lower, 1)} teeth`);
  });

  test('shark teeth stand along the edge, just inside the jaw\'s outline, so they are hidden with the mouth shut', () => {
    for (const snout of ['snout', 'pointed-snout']) {
      const skin = like('plain', { parts: [{ id: snout }, { id: 'shark-teeth' }] });
      // the jaw's outline seen from above, as the hull round it (it bulges everywhere), and each tooth inside it
      const pts = [...on(skin, 'lower jaw'), ...on(skin, 'mouth inside')].map((v) => v.at.slice(0, 2)).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const half = (list) => list.reduce((h, p) => { while (h.length > 1 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); return h; }, []);
      const hull = [...half(pts).slice(0, -1), ...half([...pts].reverse()).slice(0, -1)];
      const inside = (p) => hull.every((a, i) => turn(a, hull[(i + 1) % hull.length], p) > 0);
      // and near it, like Plain's fangs at the lip: how far a point is in from the nearest side of the hull
      const depth = (p) => Math.min(...hull.map((a, i) => { const b = hull[(i + 1) % hull.length]; return turn(a, b, p) / Math.hypot(b[0] - a[0], b[1] - a[1]); }));
      for (const { at } of [...on(skin, 'fang'), ...on(skin, 'lower tooth')]) {
        assert.ok(inside(at), `${snout}: a tooth at (${at[0].toFixed(2)}, ${at[1].toFixed(2)})`);
        assert.ok(depth(at) < 0.14, `${snout}: a tooth at (${at[0].toFixed(2)}, ${at[1].toFixed(2)}) is ${depth(at).toFixed(2)} in from the edge`);
      }
    }
  });

  test('shark teeth need a snout: a beak\'s jaw is its own shape, which they would poke out of', () => {
    assert.throws(() => headModel(like('eagle', { parts: [{ id: 'hooked-beak' }, { id: 'shark-teeth' }] })), /shark teeth need a snout/);
  });

  test('a pupil that turns on its ball stays on it, looking as far either way, on every eye that turns', () => {
    // as the game turns it (HEAD_V): rigidly about the eye's middle, by as much as LOOK_TURN (0.4) either way; every
    // point must stay out from the ball, whose size is read from its extents
    // (Tiger's cat eye, older, is left out: its pupil dips 0.004 of the way into the ball at the far turn, too little to see)
    const eyes = [{ id: 'eye', pupil: 2.1, glint: 3 }, { id: 'almond-eye' }, { id: 'almond-eye', pupil: 'slit' }, { id: 'almond-eye', pupil: 'dark', opening: 'rounded' }];
    for (const eye of eyes) {
      const m = headModel(like('plain', { parts: [{ id: 'snout' }, eye] })), [mu, mv] = m.eye.turn;
      const pick = (f) => { const o = []; for (let p = 0; p < m.ID.length; p++) if (f(p)) o.push([m.P[p * 3], m.P[p * 3 + 1], m.P[p * 3 + 2]]); return o; };
      const ball = pick((p) => m.ID[p] === 8 && m.R[p] === 3 && m.P[p * 3 + 1] > 0);
      const R = [0, 1, 2].map((i) => (Math.max(...ball.map((v) => v[i])) - Math.min(...ball.map((v) => v[i]))) / 2);
      const c = [mu, mv, Math.min(...ball.map((v) => v[2])) + R[2]];
      for (const a of [-0.4, 0.4]) {
        const cs = Math.cos(a), sn = Math.sin(a);
        const out = pick((p) => m.LK[p] > 1.5).map(([u, v, w]) => {
          const du = u - mu, dv = v - mv, U = mu + du * cs - dv * sn, V = mv + du * sn + dv * cs;
          return Math.hypot((U - c[0]) / R[0], (V - c[1]) / R[1], (w - c[2]) / R[2]);
        });
        assert.ok(Math.min(...out) > 1, `${JSON.stringify(eye)} turned ${a}: a point ${Math.min(...out).toFixed(3)} of the way out`);
      }
    }
  });

  test('the almond eye\'s pupil is round on an iris, a slit across it, or dark, as big as an iris, with only a glint', () => {
    const eye = (pupil) => like('plain', { parts: [{ id: 'snout' }, { id: 'almond-eye', pupil }] });
    const ROLE = { eye: 3, pupil: 4, iris: 6 };
    // how wide the pupil (in the pupil color) is across its length: from its two farthest points, how far the others stray
    const narrow = (skin) => {
      const ps = on(skin, 'pupil').filter((v) => v.role === ROLE.pupil && v.at[1] > 0).map((v) => v.at);
      const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      let [a, b] = [ps[0], ps[0]];
      for (const p of ps) for (const q of ps) if (d(p, q) > d(a, b)) [a, b] = [p, q];
      const L = d(a, b), off = (p) => { const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / (L * L); return d(p, a.map((x, k) => x + t * (b[k] - x))); };
      return (2 * Math.max(...ps.map(off))) / L;
    };
    assert.ok(narrow(eye('round')) > 0.8, `a round pupil: ${narrow(eye('round')).toFixed(2)} as wide as long`);
    assert.ok(narrow(eye('slit')) < 0.35, `a slit: ${narrow(eye('slit')).toFixed(2)} as wide as long`);
    assert.ok(on(eye('slit'), 'iris').length > 0, 'on an iris');
    const dark = eye('dark');
    assert.equal(on(dark, 'iris').length, 0, 'a dark eye has no iris');
    assert.ok(on(dark, 'eye').some((v) => v.role === ROLE.eye), 'its ball is the eye color');
    assert.ok(narrow(dark) > 0.8, `a dark pupil is round: ${narrow(dark).toFixed(2)} as wide as long`);
    // as big across as the round pupil's iris, so the eye color shows round it
    const across = (vs) => Math.max(...vs.map((v) => v.at[0])) - Math.min(...vs.map((v) => v.at[0]));
    const big = (vs) => across(vs.filter((v) => v.at[1] > 0));
    const iris = big(on(eye('round'), 'iris')), pupil = big(on(dark, 'pupil').filter((v) => v.role === ROLE.pupil));
    assert.ok(Math.abs(pupil - iris) < 0.02, `dark pupil ${pupil.toFixed(3)} across, iris ${iris.toFixed(3)}`);
  });

  test('the almond eye\'s opening is pointed, or rounded and taller', () => {
    // the ink rim round the opening: how tall it is against how long, seen from straight above the eye
    const shape = (opening) => {
      const rim = on(like('plain', { parts: [{ id: 'snout' }, { id: 'almond-eye', opening }] }), 'eye').filter((v) => v.role === 4 && v.at[1] > 0);
      const d = (k) => Math.max(...rim.map((v) => v.at[k])) - Math.min(...rim.map((v) => v.at[k]));
      return d(1) / d(0);
    };
    assert.ok(shape('rounded') > shape('pointed') * 1.1, `rounded ${shape('rounded').toFixed(2)}, pointed ${shape('pointed').toFixed(2)}`);
  });

  test('a Skin may make the round eye\'s pupil and glint bigger', () => {
    // how much of the pupil (or the white glint) stands out of the eye's ball, as the box round it seen from above
    const area = (skin, white) => {
      const ball = on(skin, 'eye').filter((v) => v.role === 3 && v.at[1] > 0).map((v) => v.at);
      const mid = [0, 1, 2].map((k) => (Math.max(...ball.map((p) => p[k])) + Math.min(...ball.map((p) => p[k]))) / 2);
      const R = [0, 1, 2].map((k) => (Math.max(...ball.map((p) => p[k])) - Math.min(...ball.map((p) => p[k]))) / 2);
      const ps = on(skin, 'pupil').filter((v) => (white ? !v.role : v.role === 4) && v.at[1] > 0).map((v) => v.at).filter((p) => p.reduce((t, x, k) => t + ((x - mid[k]) / R[k]) ** 2, 0) > 1.0001);
      const d = (k) => Math.max(...ps.map((p) => p[k])) - Math.min(...ps.map((p) => p[k]));
      return d(0) * d(1);
    };
    const plain = json('plain'), big = like('plain', { parts: [{ id: 'snout' }, { id: 'eye', pupil: 1.8, glint: 2.5 }] });
    assert.ok(area(big, false) > area(plain, false) * 2, 'a bigger pupil');
    assert.ok(area(big, true) > area(plain, true) * 2, 'a bigger glint');
  });

  test('a Part takes only the choices it offers', () => {
    assert.deepEqual(partFaults({ id: 'almond-eye', pupil: 'slit', opening: 'rounded' }), []);
    assert.deepEqual(partFaults({ id: 'eye', pupil: 1.8, glint: 2.5, headPattern: true }), []);
    assert.equal(partFaults({ id: 'almond-eye', pupil: 'square' }).length, 1);
    assert.equal(partFaults({ id: 'eye', pupil: 0.5 }).length, 1, 'only bigger');
    assert.equal(partFaults({ id: 'teeth', pupil: 'slit' }).length, 1, 'a choice another Part offers');
    assert.throws(() => headModel(like('plain', { parts: [{ id: 'snout' }, { id: 'almond-eye', pupil: 'square' }] })), /pupil/);
  });
});

describe('tail ends (spec 8.2, issue 267)', () => {
  test('a Skin picks at most one tail end, and Cute\'s is the heart tail', () => {
    for (const name of names) assert.ok(json(name).parts.filter(({ id }) => TAIL_END_IDS.includes(id)).length <= 1, name);
    assert.equal(tailEnd(json('cute')).id, 'heart-tail');
    assert.equal(tailEnd(json('plain')), null);
    assert.throws(() => tailEnd({ name: 'test-two-tails', parts: [{ id: 'heart-tail' }, { id: 'flukes' }] }), /more than one tail end/);
  });
  for (const id of TAIL_END_IDS) {
    test(`${id}: lies flat behind the tail's tip, 2 body widths across, and starts inside the tube`, () => {
      const m = tailEnd({ name: `test-${id}`, parts: [{ id }] }).model, P = [];
      for (let p = 0; p < m.P.length / 3; p++) P.push([m.P[p * 3], m.P[p * 3 + 1], m.P[p * 3 + 2]]);
      const across = Math.max(...P.map(([, y]) => y)) - Math.min(...P.map(([, y]) => y)); // in body radii
      assert.ok(Math.abs(across - 4) < 0.1, `${across.toFixed(2)} body radii across`);
      assert.ok(Math.max(...P.map(([, , z]) => Math.abs(z))) < 0.25, 'flat: thinner than half the tube');
      assert.ok(Math.min(...P.map(([x]) => x)) < 0, 'its root is inside the tube, so no gap shows at the tip');
      assert.ok(Math.max(...P.map(([x]) => x)) > 1, 'it reaches out behind the tip');
    });
  }
  test('with a tail end the body tapers only to 0.85 × its radius, then rounds off over its last radius', () => {
    assert.equal(tailTaper(1, 10), 1); // no taper before the tail
    assert.ok(Math.abs(tailTaper(0.55, 1) - 0.85) < 1e-9); // where the body would end at its tip's width
    let last = Infinity;
    for (let e = 1; e >= 0; e -= 0.05) { const t = tailTaper(0.55, e); assert.ok(t <= last + 1e-12); last = t; }
    assert.ok(last < 0.85 * 0.5, `closes to ${last.toFixed(2)} at the tip`);
  });
});

describe('Parts on the back (spec 8.2, issue 270)', () => {
  // a Snake of Length L: its Body length, body radius and drawn head radius
  const at = (L) => { const r = radiusFor(L); return { len: bodyLength(L), r, hr: r * HEAD_SCALE * HEAD_DRAWN }; };
  const pieces = (id, L) => { const { len, r, hr } = at(L); return backPieces(id, len, r, hr); };
  test('a Skin picks at most one, from the Parts library', () => {
    for (const id of BACK_PART_IDS) assert.ok(PART_IDS.includes(id), id);
    for (const name of names) assert.ok(json(name).parts.filter(({ id }) => BACK_PART_IDS.includes(id)).length <= 1, name);
    assert.equal(backPart(json('plain')), null);
    assert.equal(backPart({ name: 'test-fin', parts: [{ id: 'dorsal-fin' }] }).id, 'dorsal-fin');
    assert.throws(() => backPart({ name: 'test-two-backs', parts: [{ id: 'dorsal-fin' }, { id: 'spikes' }] }), /more than one Part on the back/);
  });
  test('Fire\'s spikes: 1 at Length 10, 3 at 25, 6 at 60, 8 from about 200 on', () => {
    assert.deepEqual([10, 25, 60, 200, 1000].map((L) => pieces('spikes', L).length), [1, 3, 6, 8, 8]);
  });
  test('the spikes stand from just behind the head, each front inside the smaller of 20 radii and 30% of the Body length, smaller toward the tail', () => {
    for (const L of [10, 25, 60, 200, 1000]) {
      const { len, r, hr } = at(L), list = pieces('spikes', L);
      assert.equal(list[0].d, hr * BACK_FROM);
      for (const p of list) assert.ok(p.d < Math.min(BACK_REACH * r, 0.3 * len), `Length ${L}: a spike's front ${(p.d / r).toFixed(1)} r from the head`);
      for (let k = 1; k < list.length; k++) assert.ok(list[k].k < list[k - 1].k, `Length ${L}: spike ${k + 1} is smaller than the one before`);
    }
  });
  test('Shark\'s fin: one, its front just behind the head, at any Length', () => {
    for (const L of [10, 25, 60, 200, 1000]) {
      const { hr } = at(L), list = pieces('dorsal-fin', L);
      assert.equal(list.length, 1, `Length ${L}`);
      assert.equal(list[0].d, hr * BACK_FROM);
    }
  });
});
