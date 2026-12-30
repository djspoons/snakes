// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Skin checker's rules (spec 12, Part B, rules 10 to 15): does a Skin look right wherever a Snake's parts meet?
// It judges the Skin's data and pictures alone, with the seam list, the Arena floors and the Snake colors. Pure:
// run.mjs reads the folders and writes the report, and test/skin-check.test.js proves each rule on a Skin that breaks it.

import { skinColors, frontMap, BELLY_HALF, BODY_W as W, BODY_H as H, HEAD_N as N, PERIOD, FRONT_PAD, NO_PIECE, PATTERN_U, PATTERN_V } from '../../src/app/skins.js';
import { COLLAR, HEAD_DRAWN, PART_IDS, BUILT_IN_COLORS, partFaults, upperHead } from '../../src/app/mesh3d.js';
import { ARENA_TINT, BOT_COLORS, PLAYER_COLOR, MIN_R, MAX_R, headRadius } from '../../src/logic/rules.js';

export const RULES = {
  10: { title: 'Colors match in every sliding band', hint: "Keep the head pattern ahead of the head–neck band, or give both sides of the seam the same color." },
  11: { title: 'Contrast only on fixed seams', hint: "Give the Part the head's own color where it meets the head, or make its seam a fixed one (a change to the model, checked by the parts-and-motion checker). The mouth line is the one sliding seam that may contrast." },
  12: { title: 'The body pattern tiles', hint: 'Draw each piece that runs over an edge of body.png again at the opposite edge, and space an even pattern (such as belly scales) so the repeat (512 pixels) divides evenly.' },
  13: { title: 'Easy to see on every floor', hint: 'Make the back and the belly lighter, or more different from the darkest floors.' },
  14: { title: 'Parts come from the Parts library', hint: 'Pick a Part from the library, or add the new Part to it first, checked by the parts-and-motion checker. Pick only the choices a Part offers (PART_CHOICES in src/app/mesh3d.js), and give the beak, glint and mouth colors fixed, since they are built into the head.' },
  15: { title: 'Pattern pieces are whole at the collar', hint: 'Break the piece up, so that each piece begins and ends within one repeat and stays clear of the next.' },
  layers: { title: 'Every layer has a color', hint: 'Add a color to that pattern in skin.json, or take the layer out of the picture.' },
};

export const TOLERANCES = {
  same: 10, // ΔE (CIE76) under which two colors count as the same
  share: 0.005, // how much of a band a color must cover to count
  spacing: 0.1, // how much an even spacing may change across the repeat
  rows: 0.05, // the share of rows whose spacing may change by more
  jump: 0.01, // how much more of a join may jump than 1.5 × the worst place inside the pattern
  sides: 3, back: 2.5, // contrast (WCAG) against every floor
};
const T = TOLERANCES;

// ---- colors
const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const css = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const linear = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const luminance = (c) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function lab(c) {
  const [r, g, b] = c.map(linear);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const deltaE = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const same = (a, b) => deltaE(a, b) < T.same;

// ---- the body pattern, as the game draws it
const UNIT = W / PERIOD; // pixels a unit along the body
const on = (gray, i) => gray[i] > 127;
// which layer shows at a pixel: the last one on, or -1 where none is, so the plain color shows
const topOn = (layers, i) => { for (let j = layers.length - 1; j >= 0; j--) if (on(layers[j], i)) return j; return -1; };
// the pictures' colors, by name: a region's plain color, or 'backPattern 2' for the back's third
const nameOf = (region, j) => (j < 0 ? region : `${region}Pattern ${j}`);
// (the head's plain color is the back's)
const colorOf = (k, name) => { const [of, j] = name.split(' '); return j === undefined ? k[of === 'head' ? 'back' : of] : k[of][j]; };
const isBelly = (y) => Math.abs((y + 0.5) / H - 0.5) < BELLY_HALF;
const collarOf = (r) => COLLAR * HEAD_DRAWN * headRadius({ r });
const collars = [collarOf(MIN_R), collarOf(MAX_R)]; // from the smallest Snake to the largest, in units
const begins = (byte) => (byte / 254) * (PERIOD + 2 * FRONT_PAD) - FRONT_PAD; // the front map's byte, in units

const ROWS = [...Array(H).keys()];
const BACK_ROWS = ROWS.filter((y) => !isBelly(y)), BELLY_ROWS = ROWS.filter(isBelly);
const SIDE_ROWS = [Math.round(H * 0.25), Math.round(H * 0.75)]; // the sides: the outline seen from above

// ---- rules 12, 14 and 15 judge the pictures and the Parts, whatever the Snake's color

// Each color by itself, so that one can't hide a bad join in another: where it shows is judged as a picture of its own.
function tiles(layers) {
  const shows = layers.map((_, j) => layers[0].map((_, i) => (topOn(layers, i) === j ? 255 : 0)));
  const each = shows.map(tilesAlone), bad = each.findIndex((r) => !r.pass);
  if (bad < 0) return each[0];
  return { ...each[bad], detail: (layers.length > 1 ? `pattern color ${bad + 1}: ` : '') + each[bad].detail };
}
function tilesAlone(body) {
  const marks = [];
  // along the body, an evenly spaced pattern keeps its spacing across the repeat: from where one piece begins to where
  // the next does, row by row
  let changed = 0;
  for (const y of ROWS) {
    const at = [];
    for (let x = 0; x < W; x++) if (on(body, y * W + x) && !on(body, y * W + ((x + W - 1) % W))) at.push(x);
    if (at.length < 3) continue;
    const gaps = at.slice(1).map((x, i) => x - at[i]), across = at[0] + W - at.at(-1);
    const lo = Math.min(...gaps), hi = Math.max(...gaps);
    if (hi > lo * 1.15 + 1) continue; // not an even pattern: only its joins are judged
    if (across > hi * (1 + T.spacing) + 1 || across < lo * (1 - T.spacing) - 1) { changed++; marks.push([at[0], y], [at.at(-1), y]); }
  }
  // and its pieces join: the last column jumps to the first (on the back and on the
  // belly, each by itself, so one can't hide the other), and the last row to the first (the two
  // sides of the spine), hardly more often than neighbors inside the pattern do
  const jumps = (pairs) => pairs.filter(([a, b]) => on(body, a) !== on(body, b));
  const columns = (side) => (x) => side.map((y) => [y * W + x, y * W + ((x + 1) % W)]);
  const rows = (y) => [...Array(W).keys()].map((x) => [y * W + x, ((y + 1) % H) * W + x]);
  const judge = (lines, last) => {
    const worst = Math.max(...[...Array(last).keys()].filter((k) => lines !== rows || isBelly(k) === isBelly(k + 1)).map((k) => jumps(lines(k)).length / lines(k).length));
    const join = jumps(lines(last)), share = join.length / lines(last).length;
    const ok = share <= worst * 1.5 + T.jump;
    if (!ok) for (const [a, b] of join) marks.push([a % W, Math.floor(a / W)], [b % W, Math.floor(b / W)]);
    return { ok, share, worst };
  };
  const back = judge(columns(BACK_ROWS), W - 1), belly = judge(columns(BELLY_ROWS), W - 1), round = judge(rows, H - 1), pc = (v) => `${(100 * v).toFixed(1)}%`;
  const even = changed / H <= T.rows;
  return {
    pass: even && back.ok && belly.ok && round.ok,
    detail: `an even spacing changes at the repeat in ${pc(changed / H)} of rows (${pc(T.rows)} may); where the repeats join, ${pc(back.share)} of the back jumps (inside, up to ${pc(back.worst)}) and ${pc(belly.share)} of the belly (inside, up to ${pc(belly.worst)}); ${pc(round.share)} of the join on the spine (inside, up to ${pc(round.worst)})`,
    picture: 'body', marks: even ? marks.slice(changed * 2) : marks,
  };
}

// Each Part, and each choice made for it, is one the library offers; and the colors built into the head model (the beak,
// the glint, the inside of the mouth) are fixed.
function fromLibrary(skin) {
  const missing = skin.parts.map((p) => p.id).filter((id) => !PART_IDS.includes(id));
  const wrong = [
    ...(missing.length ? [`not in the Parts library: ${missing.join(', ')}`] : []),
    ...skin.parts.filter((p) => PART_IDS.includes(p.id)).flatMap(partFaults),
    ...BUILT_IN_COLORS.filter((c) => skin.colors[c] && !skin.colors[c].fixed).map((c) => `its ${c} color changes with the Snake's, but it is built into the head, so it must be fixed`),
  ];
  const picked = skin.parts.map(({ id, headPattern, ...choices }) => id + (Object.keys(choices).length ? ` (${Object.entries(choices).map(([k, v]) => `${k} ${v}`).join(', ')})` : '')).join(', ');
  const built = BUILT_IN_COLORS.filter((c) => skin.colors[c]).map((c) => `${c} ${skin.colors[c].fixed}`);
  return { pass: !wrong.length, detail: wrong.join('; ') || picked + (built.length ? `; built in: ${built.join(', ')}` : '') };
}

// Each piece the Player sees, joined over the spine and the repeat's end as it is on the body, must be hidden or shown
// whole for every length the collar takes. The front map says where the game takes each pixel's piece to begin.
// Pieces of different colors that touch are one piece.
function wholeAtCollar(layers) {
  const front = frontMap(layers), L = W * 2; // the body's first two repeats
  const body = layers[0].map((_, i) => Math.max(...layers.map((l) => l[i])));
  const seen = new Uint8Array(L * H), marks = [], cut = [];
  let pieces = 0;
  for (let s = 0; s < L * H; s++) {
    const x0 = s % L, y0 = (s - x0) / L;
    if (seen[s] || !on(body, y0 * W + (x0 % W))) continue;
    const members = [], stack = [s];
    let lo = Infinity, hi = -Infinity;
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % L, y = (p - x) / L, byte = front[y * W + (x % W)];
      const start = byte === NO_PIECE ? Infinity : begins(byte) + (x >= W ? PERIOD : 0);
      members.push([x, y, start]);
      lo = Math.min(lo, start);
      hi = Math.max(hi, start);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, (y + 1) % H], [x, (y + H - 1) % H]]) {
        const q = ny * L + nx;
        if (nx < 0 || nx >= L || seen[q] || isBelly(ny) !== isBelly(y) || !on(body, ny * W + (nx % W))) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    pieces++;
    // it is cut by a collar that hides the part beginning at lo and shows the part beginning at hi
    const from = Math.max(lo, collars[0]), to = Math.min(hi, collars[1]);
    if (hi > lo && from < to) {
      cut.push([from, to]);
      for (const [x, y, start] of members) if (start <= lo && x < W) marks.push([x, y]);
    }
  }
  return {
    pass: !cut.length,
    detail: cut.length ? `${cut.length} of ${pieces} pieces are part hidden and part shown, for a collar ${cut.map(([a, b]) => `${a.toFixed(1)} to ${b.toFixed(1)}`).slice(0, 3).join(', ')} units long (it is ${collars.map((c) => c.toFixed(1)).join(' to ')})` : `all ${pieces} pieces of the first two repeats are hidden or shown whole, for a collar of ${collars.map((c) => c.toFixed(1)).join(' to ')} units`,
    picture: 'body', marks,
  };
}

// ---- rules 10, 11 and 13 judge colors, so each Snake color in turn

const headU = (x) => PATTERN_U[0] + ((x + 0.5) / N) * (PATTERN_U[1] - PATTERN_U[0]);
const headV = (y) => PATTERN_V[0] + ((y + 0.5) / N) * (PATTERN_V[1] - PATTERN_V[0]);

// Which pixels of head.png are drawn on the head: 1 where the pixel's middle is on the upper head, seen from above.
function onHead(parts) {
  const drawn = new Uint8Array(N * N);
  const px = (u) => ((u - PATTERN_U[0]) / (PATTERN_U[1] - PATTERN_U[0])) * N - 0.5, py = (v) => ((v - PATTERN_V[0]) / (PATTERN_V[1] - PATTERN_V[0])) * N - 0.5;
  for (const tri of upperHead(parts)) {
    const [a, b, c] = tri.map(([u, v]) => [px(u), py(v)]);
    const side = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const range = (k) => [Math.max(0, Math.ceil(Math.min(a[k], b[k], c[k]))), Math.min(N - 1, Math.floor(Math.max(a[k], b[k], c[k])))];
    const [x0, x1] = range(0), [y0, y1] = range(1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const s = [side(a, b, x, y), side(b, c, x, y), side(c, a, x, y)];
      if (s.every((d) => d >= 0) || s.every((d) => d <= 0)) drawn[y * N + x] = 1;
    }
  }
  return drawn;
}

// Both sides of the head–neck seam, over the band it slides across: the neck as drawn, at the smallest and the largest
// size, and the head's back rim. The neck's belly meets the jaw, which is plain belly color.
function bandsMatch(k, { body, head }, front, drawn, { sliding }) {
  const band = sliding['head-neck'], marks = [];
  const shows = (counts, region) => { // the region's colors that cover enough of it to count
    const names = Object.keys(counts).filter((n) => n.startsWith(region)), total = names.reduce((sum, n) => sum + counts[n], 0);
    return names.filter((n) => counts[n] >= total * T.share);
  };
  const count = (counts, name) => { counts[name] = (counts[name] ?? 0) + 1; };
  const necks = collars.map((collar) => {
    const neck = {};
    const length = (collar / COLLAR) * band.neck;
    for (const y of ROWS) {
      for (let x = 0; x < length * UNIT; x++) {
        const i = y * W + x, hidden = front[i] !== NO_PIECE && begins(front[i]) < collar;
        count(neck, nameOf(isBelly(y) ? 'belly' : 'back', hidden ? -1 : topOn(body, i)));
      }
    }
    return { back: shows(neck, 'back'), belly: shows(neck, 'belly') };
  });
  const rim = {};
  let rims = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; headU(x) <= band.headBackRimTo; x++) {
      if (!drawn[y * N + x]) continue; // off the head, so never seen
      const j = topOn(head, y * N + x);
      count(rim, nameOf('head', j));
      rims++;
      if (j >= 0) marks.push([x, y]);
    }
  }
  if (!rims) return { pass: false, detail: 'its Parts include no snout, so it has no head to judge' };
  const lonely = (a, b) => a.filter((n) => !b.some((m) => same(colorOf(k, n), colorOf(k, m))));
  const headRim = shows(rim, 'head');
  // each size by itself, so that a color the neck shows at one size can't stand for the other; each fault told once
  const wrong = [...new Set(necks.flatMap(({ back: neckBack, belly: neckBelly }) => [
    ...lonely(headRim, neckBack).map((n) => `the head's back rim shows ${css(colorOf(k, n))} (${((100 * rim[n]) / rims).toFixed(1)}% of it), and the neck doesn't`),
    ...lonely(neckBack, headRim).map((n) => `the neck shows ${css(colorOf(k, n))}, and the head's back rim never does`),
    ...lonely(neckBelly, ['belly']).map((n) => `the neck's belly shows ${css(colorOf(k, n))}, and the jaw never does`),
  ]))];
  return { pass: !wrong.length, detail: wrong.join('; ') || `the neck and the head's back rim both show ${headRim.map((n) => css(colorOf(k, n))).join(' and ')}, and the neck's belly and the jaw ${css(k.belly)}`, picture: 'head', marks };
}

// The colors each Part shows where it meets the head (a tail end, the tail's tip): names from skin.json, or a fixed
// color. A snout is a piece of the head itself, with no seam.
const SHOWS = {
  snout: [], 'pointed-snout': [],
  teeth: ['#fff8e8'], eye: ['eye'], nostrils: ['nose'],
  'cat-eye': ['eye'], 'cat-nose': ['nose'], 'round-ears': ['back', 'ear'],
  'almond-eye': ['eye'], 'dog-nose': ['nose'], 'pointed-ears': ['back', 'ear'],
  'hooked-beak': [], 'needle-beak': [], 'heart-ears': ['back', 'ear'], 'shark-teeth': ['#fff8e8'],
  'eagle-crest': ['#56261a', '#d66028', '#964628'], 'plume-crest': ['#2e42cd', '#cca4e6', '#70c4ec'],
  // tail ends: where each meets the tail's tip
  'heart-tail': ['#cf2fc4'], flukes: ['back'],
  // Parts on the back: where each stands on the spine
  'dorsal-fin': ['back'], spikes: ['#fad433', '#db2b21'],
};

// Where a Part's color differs from the head's, its seam must be one that never moves. The mouth line is the one
// sliding seam that may contrast.
function contrastFixed(k, skin, seams) {
  const wrong = [], fine = [];
  for (const { id } of skin.parts) {
    if (!PART_IDS.includes(id)) continue; // rule 14's to judge
    if (!SHOWS[id]) { wrong.push(`this checker doesn't know which colors ${id} shows (SHOWS, in scripts/skin-check/check.js)`); continue; }
    const shows = SHOWS[id];
    const differs = shows.map((c) => (c.startsWith('#') ? rgb(parseInt(c.slice(1), 16)) : k[c] ?? k.back)).filter((c) => !same(c, k.back));
    if (!differs.length) continue;
    const fixed = seams.fixed.includes(id);
    (fixed ? fine : wrong).push(`${id}, ${differs.map(css).join(' and ')} on ${css(k.back)}${fixed ? '' : ', though its seam isn\'t in the seam list as fixed'}`);
  }
  if (!same(k.back, k.belly)) fine.push(`the mouth line, ${css(k.back)} on ${css(k.belly)}`);
  return { pass: !wrong.length, detail: wrong.join('; ') || `contrast only where it may be: ${fine.join('; ')}` };
}

// The back and the sides, each half of the Snake by itself, so that a bright one can't hide a dark one: at least half
// of each must be in colors that stand out from the floor.
function easyToSee(k, body) {
  const covers = (region) => (rows) => { // each color's share of the rows
    const n = {};
    for (const y of rows) for (let x = 0; x < W; x++) { const name = nameOf(region, topOn(body, y * W + x)); n[name] = (n[name] ?? 0) + 1 / (rows.length * W); }
    return Object.entries(n).map(([name, share]) => ({ color: colorOf(k, name), share }));
  };
  const backs = [BACK_ROWS.filter((y) => y < H / 2), BACK_ROWS.filter((y) => y >= H / 2)].map(covers('back'));
  const sides = SIDE_ROWS.map((y) => [y]).map(covers('belly'));
  // the contrast that at least half of a half reaches, in the worse half
  const reach = (half, tint) => {
    let sum = 0;
    for (const { c, share } of half.map((h) => ({ c: contrast(h.color, rgb(tint)), share: h.share })).sort((a, b) => b.c - a.c)) if ((sum += share) >= 0.5 - 1e-9) return c;
    return 0;
  };
  const worst = (halves, tint) => Math.min(...halves.map((h) => reach(h, tint)));
  const floors = Object.entries(ARENA_TINT).map(([name, tint]) => ({ name, back: worst(backs, tint), sides: worst(sides, tint) }));
  const list = (halves) => [...new Set(halves.flatMap((h) => h.filter((c) => c.share >= T.share).map((c) => css(c.color))))].join(', ');
  return {
    pass: floors.every((f) => f.back >= T.back && f.sides >= T.sides),
    detail: `the contrast that half of the back (${list(backs)}) reaches (at least ${T.back}) and half of the sides (${list(sides)}, at least ${T.sides}): ${floors.map((f) => `${f.name} ${f.back.toFixed(2)} and ${f.sides.toFixed(2)}`).join(', ')}`,
  };
}

// Every layer a picture uses has a color, in each region it is on in: without one, nothing says what it should show.
function layersColored(k, { body, head }) {
  const missing = new Set();
  const look = (layers, region) => layers.forEach((l, j) => l.forEach((_, i) => { if (on(l, i) && !k[`${region(i)}Pattern`]?.[j]) missing.add(`${region(i)} pattern color ${j + 1}`); }));
  look(body, (i) => (isBelly(Math.floor(i / W)) ? 'belly' : 'back'));
  look(head, () => 'head');
  return { pass: !missing.size, detail: missing.size ? `the pictures use a layer that skin.json gives no color: ${[...missing].join(', ')}` : 'every layer the pictures use has a color' };
}

// Checks one Skin: { skin, body, head }, its skin.json and its two pictures' layers, each as gray bytes, row by row. Returns a
// result per rule: { rule, pass, detail }, with the picture its faults are in and where, if they are in one. A color rule
// that fails for some Snake colors says which, with the first one's detail.
export function checkSkin(it, seams) {
  const colors = [PLAYER_COLOR, ...BOT_COLORS], front = frontMap(it.body), drawn = onHead(it.skin.parts);
  const colored = layersColored(skinColors(it.skin, PLAYER_COLOR), it);
  if (!colored.pass) return [{ rule: 'layers', ...colored }]; // no other rule can be judged without it
  const everyColor = (judge) => {
    const all = colors.map((c) => ({ c, ...judge(skinColors(it.skin, c)) })), failed = all.filter((r) => !r.pass);
    if (!failed.length) return all[0];
    const which = failed.length === all.length ? '' : `on ${failed.length} of ${all.length} Snake colors (${failed.map((r) => css(rgb(r.c))).join(', ')}): `;
    return { ...failed[0], detail: which + failed[0].detail };
  };
  const results = {
    10: everyColor((k) => bandsMatch(k, it, front, drawn, seams)),
    11: everyColor((k) => contrastFixed(k, it.skin, seams)),
    12: tiles(it.body),
    13: everyColor((k) => easyToSee(k, it.body)),
    14: fromLibrary(it.skin),
    15: wholeAtCollar(it.body),
  };
  return Object.entries(results).map(([rule, { pass, detail, picture, marks }]) => ({ rule: +rule, pass, detail, ...(!pass && marks?.length ? { picture, marks } : {}) }));
}
