// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The parts-and-motion checker (spec 12, rules 1 to 9), the page run.mjs opens. It plays the motion set on the game's
// own model (mesh3d.js) with the test Skin, and for every checked frame draws five pictures of the same moment: the
// flat colors, which Snake and part each pixel is (nearest surface and farthest), and how near the camera it is
// (nearest and farthest). The rules are checked on those pictures, plus the head model posed as the game's head
// shader poses it, for the rules about the head's own frame (5, 6, 9). window.__check(opts) runs it.

import { Application, Container } from 'pixi.js';
import { createMeshSnakes, headModel, tailEnd, TALL, PART_IDS, PARTS_LIBRARY, SNOUTS, BODY_PATTERN, PART_NAMES, K, COLLAR, HINGE, HINGE_Z, TIP_PIVOT, MOUTH_ANGLE } from '../../src/app/mesh3d.js';
import { loadSkins } from '../../src/app/skin-folders.js';
import { BELLY_HALF, BODY_W, BODY_H, HEAD_N, PERIOD, stripeMap } from '../../src/app/skins.js';
import { SCENES, DT } from './scenes.js';

const W = 1000, H = 800;
const app = new Application();
await app.init({ width: W, height: H, background: 0x000000, antialias: false, depth: true, resolution: 1, preference: 'webgl', preserveDrawingBuffer: true, autoStart: false });
app.ticker.stop();
document.body.appendChild(app.canvas);
const gl = app.renderer.gl;
const world = new Container(), shadowLayer = new Container(), jawLayer = new Container(), snakeLayer = new Container();
world.addChild(shadowLayer, jawLayer, snakeLayer);
app.stage.addChild(world);
shadowLayer.visible = false; // the pictures leave the floor bare
const skins = await loadSkins();

// ---- the test Skin: each part in its own flat color, the body's pattern in bold stripes, no light (spec 12)
export const TEST = { back: [40, 110, 235], stripe: [255, 220, 30], belly: [235, 235, 235] };
const PC = [[0, 0, 0], TEST.back, [150, 90, 230], [120, 20, 40], [240, 140, 40], [200, 60, 60], [255, 255, 200], [255, 250, 190], [255, 255, 255], [255, 200, 0], [20, 20, 20], [60, 20, 20], [235, 40, 200], [235, 40, 200], [235, 40, 200], [40, 220, 140], [250, 120, 20]];
// Its body pattern: three bold bars a repeat across the back, the belly plain; worn with Plain's head shapes as
// 'test-plain', with Tiger's as 'test-tiger', and so on for each Skin with shapes of its own.
function testSkin(name) {
  const body = document.createElement('canvas');
  body.width = BODY_W; body.height = BODY_H;
  const g = body.getContext('2d', { willReadFrequently: true }), U = BODY_W / PERIOD;
  g.fillStyle = '#000'; g.fillRect(0, 0, BODY_W, BODY_H);
  g.fillStyle = '#fff';
  const belly = [Math.round(BODY_H * (0.5 - BELLY_HALF)), Math.round(BODY_H * (0.5 + BELLY_HALF))];
  for (const from of [10, 55, 100]) { g.fillRect(Math.round(from * U), 0, Math.round(18 * U), belly[0]); g.fillRect(Math.round(from * U), belly[1], Math.round(18 * U), BODY_H - belly[1]); }
  const d = g.getImageData(0, 0, BODY_W, BODY_H).data, gray = new Uint8Array(BODY_W * BODY_H);
  for (let i = 0; i < gray.length; i++) gray[i] = d[i * 4];
  const f = stripeMap([gray]), stripes = document.createElement('canvas');
  stripes.width = BODY_W; stripes.height = BODY_H;
  const sg = stripes.getContext('2d'), im = sg.createImageData(BODY_W, BODY_H);
  for (let i = 0; i < f.length; i++) im.data.set([f[i], f[i], f[i], 255], i * 4);
  sg.putImageData(im, 0, 0);
  const head = document.createElement('canvas');
  head.width = head.height = HEAD_N;
  return { skin: { ...skins[name].skin, name: `test-${name}` }, body, stripes, head };
}
skins['test-plain'] = testSkin('plain');
skins['test-tiger'] = testSkin('tiger');
skins['test-wolf'] = testSkin('wolf');
skins['test-cute'] = testSkin('cute');
skins['test-eagle'] = testSkin('eagle');
skins['test-humm'] = testSkin('humm');

// ---- the rule-breaking models (spec 12): each breaks one rule on purpose, and the checker must catch it
// eyes left behind when the mouth opens: they stay with the lower jaw, not riding the upper head round them
PARTS_LIBRARY['test-loose-eye'] = (m) => {
  const g0 = m.groups.length;
  PARTS_LIBRARY.eye(m);
  for (const g of m.groups.slice(g0)) for (let k = g.from; k < g.to; k++) m.KP[k] = 0; // drawn with the jaw
};
// a hat too big for the head box: a tall round crown on top between the eyes, wholly ahead of where the head bends,
// so it rides the opening head as one piece and breaks the head box alone
PARTS_LIBRARY['test-hat'] = (m) => {
  m.surface((a, b) => { const ph = b * Math.PI * 2, rad = 0.17 * Math.sqrt(Math.max(0, 1 - a ** 6)); return [0.13 + Math.cos(ph) * rad, Math.sin(ph) * rad, 0.5 + 1.1 * a]; }, 10, 20, { color: () => 1, anchor: 0.13, id: 13 });
};
const withParts = (name, parts) => { const t = testSkin('plain'); t.skin = { ...t.skin, name, parts }; return t; };
skins['test-loose-eyes'] = withParts('test-loose-eyes', [{ id: 'snout' }, { id: 'teeth' }, { id: 'test-loose-eye' }, { id: 'nostrils' }]);
skins['test-flukes'] = withParts('test-flukes', [{ id: 'snout' }, { id: 'teeth' }, { id: 'eye' }, { id: 'nostrils' }, { id: 'flukes' }]);
skins['test-fin'] = withParts('test-fin', [{ id: 'snout' }, { id: 'teeth' }, { id: 'eye' }, { id: 'nostrils' }, { id: 'dorsal-fin' }]);
skins['test-spikes'] = withParts('test-spikes', [{ id: 'snout' }, { id: 'teeth' }, { id: 'eye' }, { id: 'nostrils' }, { id: 'spikes' }]);
skins['test-hat'] = withParts('test-hat', [{ id: 'snout' }, { id: 'teeth' }, { id: 'eye' }, { id: 'nostrils' }, { id: 'test-hat' }]);
// the face choices no Skin wears yet (issue 300): shark teeth, and the almond eye's slit pupil, until Shark is built
skins['test-faces'] = withParts('test-faces', [{ id: 'snout' }, { id: 'shark-teeth' }, { id: 'almond-eye', pupil: 'slit' }, { id: 'nostrils' }]);
// what each model is: the test Skin it wears, what it breaks in the model, and the rule it must fail (none: it must pass)
export const MODELS = {
  plain: { label: "Plain's shapes", skin: 'test-plain' },
  tiger: { label: "Tiger's shapes (pointed snout, cat eyes and nose, ears)", skin: 'test-tiger' },
  wolf: { label: "Wolf's shapes (almond eyes, dog nose, pointed ears)", skin: 'test-wolf' },
  cute: { label: "Cute's shapes (heart ears, heart tail, big pupils and glints)", skin: 'test-cute' },
  eagle: { label: "Eagle's shapes (hooked beak, eagle crest, cat eyes)", skin: 'test-eagle' },
  humm: { label: "Hummingbird's shapes (needle, plume crest, dark almond eyes with a rounded opening)", skin: 'test-humm' },
  flukes: { label: "the flukes (Shark's tail end, waiting for its Skin)", skin: 'test-flukes' },
  faces: { label: 'shark teeth and slit almond eyes, on a test Skin until Shark is built', skin: 'test-faces' },
  fin: { label: "the dorsal fin (Shark's, on the back, waiting for its Skin)", skin: 'test-fin' },
  spikes: { label: "the spikes (Fire's, on the back, waiting for its Skin)", skin: 'test-spikes' },
  'shape-off': { label: 'the neck does not rise with the head', skin: 'test-plain', breaks: { shape: true }, rule: 3 },
  'collar-fade': { label: 'a soft collar edge: the pattern fades in behind the head', skin: 'test-plain', fade: true, rule: 8 },
  'round-off': { label: 'Bounce corners and curls not rounded', skin: 'test-plain', breaks: { round: true }, rule: 7 },
  'bump-off': { label: 'no crossing bump', skin: 'test-plain', breaks: { bump: true }, rule: 2 },
  'bend-old': { label: 'the upper head bends ahead of a hinge mid-head, as it once did', skin: 'test-plain', breaks: { bendOld: true }, rule: 6 },
  'loose-eyes': { label: 'eyes left behind when the mouth opens', skin: 'test-loose-eyes', rule: 5 },
  hat: { label: 'a hat too big for the head box', skin: 'test-hat', rule: 9 },
  'tail-stiff': { label: 'a tail end that always points straight back from the head, not the way its tail points', skin: 'test-flukes', breaks: { tail: true }, rule: 3 },
  'fold-off': { label: 'spikes on the back that never fold, where the body passes over them', skin: 'test-spikes', breaks: { fold: true }, rule: 3, kind: 'the back part passes through' },
  'one-slice': { label: 'every Snake in one depth slice', skin: 'test-plain', oneSlice: true, rule: 1 },
  'lab-jaw': { label: 'the lower jaw drawn with its own Snake, not under the others', skin: 'test-plain', labJaw: true, rule: 1 },
};
const BACK = PART_NAMES.indexOf('back part'), TAIL = PART_NAMES.indexOf('tail end');
const glc = (c) => `vec3(${c.map((x) => (x / 255).toFixed(4)).join(', ')})`;
// mode 1 the test Skin, 2 ids (Snake, part, distance from the head / 8), 3 depth (how near the camera, 24 bits)
const ENC = `
vec4 depthColor(float view) {
  float e = floor((view + 4096.0) * 64.0 + 0.5); float r = floor(e / 65536.0); float g = floor((e - r * 65536.0) / 256.0); float b = e - r * 65536.0 - g * 256.0;
  return vec4(r / 255.0, g / 255.0, b / 255.0, 1.0);
}`;
const probe = {
  body: `
precision highp float;
in vec3 vN; in vec2 vUV; in float vD; in float vShade; in float vView;
uniform float uMode; uniform float uSnake;
out vec4 finalColor;
${BODY_PATTERN}${ENC}
void main() {
  float mode = mod(uMode, 10.0);
  if (mode > 2.5) { finalColor = depthColor(vView); return; }
  if (mode > 1.5) { finalColor = vec4(uSnake / 255.0, 1.0 / 255.0, clamp(floor(vD / 8.0 + 0.5), 0.0, 255.0) / 255.0, 1.0); return; }
  float on = patternOn(vUV).r;
#ifdef FADE
  on = texture(uTex, vUV).r * smoothstep(uCollar * 0.6, uCollar * 1.6, vUV.x * ${PERIOD.toFixed(1)}); // the old soft collar
#endif
  bool belly = abs(vUV.y - 0.5) < ${BELLY_HALF.toFixed(3)};
  finalColor = vec4(belly ? ${glc(TEST.belly)} : mix(${glc(TEST.back)}, ${glc(TEST.stripe)}, on), 1.0);
}`,
  head: `
precision highp float;
in vec3 vN; in vec3 vColor; in float vRole; in float vLine; in float vPat; in vec2 vHeadUV; in float vId; in float vView;
uniform float uDepthOnly; uniform float uMode; uniform float uSnake;
out vec4 finalColor;
${ENC}
vec3 partColor(float id) {
${PC.map((c, k) => `  if (id < ${k}.5) return ${glc(c)};`).join('\n')}
  return vec3(0.5);
}
void main() {
  // the jaw's depth-only pass stays depth only, except in the picture of the farthest surfaces (mode + 10)
  if (uDepthOnly > 0.5 && uMode < 9.5) { finalColor = vec4(0.0); return; }
  float mode = mod(uMode, 10.0), id = floor(vId + 0.5);
  if (mode > 2.5) { finalColor = depthColor(vView); return; }
  if (mode > 1.5) { finalColor = vec4(uSnake / 255.0, id / 255.0, 0.0, 1.0); return; }
  finalColor = vec4(partColor(id), 1.0);
}`,
};

probe.back = `
precision highp float;
in vec3 vN; in float vEdge; in float vD; in float vView;
uniform float uMode; uniform float uSnake;
out vec4 finalColor;
${ENC}
void main() {
  float mode = mod(uMode, 10.0);
  if (mode > 2.5) { finalColor = depthColor(vView); return; }
  if (mode > 1.5) { finalColor = vec4(uSnake / 255.0, ${BACK}.0 / 255.0, clamp(floor(vD / 8.0 + 0.5), 0.0, 255.0) / 255.0, 1.0); return; }
  finalColor = vec4(${glc(PC[BACK])}, 1.0);
}`;

const UPPER = (p) => p === 2 || p === 3, JAW = (p) => p === 4 || p === 5, HEAD = (p) => p >= 2 && p <= 5;
const PARENT = { 6: 'upper', 8: 'upper', 9: 'upper', 10: 'upper', 11: 'upper', 12: 'upper', 13: 'upper', 14: 'upper', 7: 'jaw' };
const EYE_PARTS = [8, 9, 10];

// ---- reading the pictures
const pics = { C: new Uint8Array(W * H * 4), IF: new Uint8Array(W * H * 4), DF: new Uint8Array(W * H * 4), IB: new Uint8Array(W * H * 4), DB: new Uint8Array(W * H * 4) };
const raw = new Uint8Array(W * H * 4);
// the box round every Snake's pixels in the id picture; the floor's color in the test Skin's picture
const BOX = { x0: 0, y0: 0, x1: W - 1, y1: H - 1 }, FLOOR = [0x20, 0x20, 0x20, 255];
function grabBox(out, fill) {
  const { x0, y0, x1, y1 } = BOX, w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w <= 0 || h <= 0) { out.fill(0); return; }
  if (fill) { for (let i = 0; i < out.length; i += 4) { out[i] = fill[0]; out[i + 1] = fill[1]; out[i + 2] = fill[2]; out[i + 3] = fill[3]; } } else out.fill(0);
  gl.readPixels(x0, H - 1 - y1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  for (let r = 0; r < h; r++) out.set(raw.subarray((h - 1 - r) * w * 4, (h - r) * w * 4), ((y0 + r) * W + x0) * 4);
}
function setBox(I) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0, p = 0; i < W * H * 4; i += 4, p++) if (I[i]) { const x = p % W, y = (p / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  Object.assign(BOX, { x0, y0, x1, y1 });
}
function grab(out) {
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  for (let y = 0; y < H; y++) out.set(raw.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); // top row first
}
const depthOf = (D, i) => (D[i] * 65536 + D[i + 1] * 256 + D[i + 2]) / 64 - 4096;
const dOf = (I, i) => I[i + 2] * 8; // distance from the head along the body

// Draw the scene as the game does (shadows aside), in one of the modes, nearest surface or farthest.
function render(views, mode, far) {
  for (const v of views) v.u.probe.uniforms.uMode = mode + (far ? 10 : 0);
  app.renderer.background.color = mode === 1 ? 0x202020 : 0x000000;
  // the farthest surface: depth test flipped, and the jaws' color pass (behind every Snake) left out, their
  // depth-only pass drawn in color instead, so depth alone decides
  jawLayer.visible = !far;
  if (far) { gl.clearDepth(0); gl.depthFunc(gl.GREATER); }
  app.renderer.render(app.stage);
  if (far) { gl.clearDepth(1); gl.depthFunc(gl.LESS); }
}

// ---- distance transform (squared, exact), for the outline rule
function edt1(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
}
// inside: a mask (Uint8Array, 1 inside) or a function of the cell
const EB = { n: 0 };
function edt(w, h, inside) {
  const n = Math.max(w, h);
  if (EB.n < n) Object.assign(EB, { n, f: new Float64Array(n), d: new Float64Array(n), v: new Int32Array(n), z: new Float64Array(n + 1) });
  const g = new Float64Array(w * h), { f, d, v, z } = EB;
  if (inside instanceof Uint8Array) { for (let i = 0; i < w * h; i++) g[i] = inside[i] ? 0 : 1e20; }
  else for (let i = 0; i < w * h; i++) g[i] = inside(i) ? 0 : 1e20;
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; edt1(f, h, d, v, z); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; edt1(f, w, d, v, z); for (let x = 0; x < w; x++) g[y * w + x] = d[x]; }
  return g;
}

// ---- the head model posed in its own frame as HEAD_V poses it (the pupils' look, then the mouth opening), before
// the tip, the heading and the lift, which move the whole head and so change nothing on it. old: the rule-breaking
// model's bend ahead of the old hinge, mid-head.
const OLD_HINGE = -0.55;
function poseHead(m, th, lookL, lookR, eyeC, out, old = false) {
  for (let k = 0; k < m.P.length / 3; k++) {
    let u = m.P[k * 3], v = m.P[k * 3 + 1], w = m.P[k * 3 + 2];
    const lk = m.LK[k];
    if (Math.abs(lk) > 1.5) {
      const a = (lk < 0 ? lookL : lookR)[0], c = Math.cos(a), s = Math.sin(a), mu = eyeC[0], mv = Math.sign(lk) * eyeC[1], du = u - mu, dv = v - mv;
      u = mu + du * c - dv * s; v = mv + du * s + dv * c;
    } else if (lk !== 0) { const L = lk < 0 ? lookL : lookR; u += L[0]; v += L[1]; w += L[2]; }
    if (m.KP[k] === 1 && th > 0 && old) {
      const t = Math.min(1, Math.max(0, (m.BU[k] - OLD_HINGE) / 0.5)), a = th * t * t * (3 - 2 * t), c = Math.cos(a), s = Math.sin(a), du = u - OLD_HINGE;
      [u, w] = [OLD_HINGE + du * c - w * s, du * s + w * c];
    } else if (m.KP[k] === 1 && th > 0) {
      const c = Math.cos(th), s = Math.sin(th), du = u - HINGE, dw = w - HINGE_Z;
      [u, w] = [HINGE + du * c - dw * s, HINGE_Z + du * s + dw * c];
    }
    out[k * 3] = u; out[k * 3 + 1] = v; out[k * 3 + 2] = w;
  }
  return out;
}

// ---- one run of the motion set for one model
window.__check = async function (opts = {}) {
  const t0 = performance.now();
  opts = { every: 2, scenes: null, model: 'plain', ...opts };
  const M = MODELS[opts.model];
  const tol = { depth: 0.22, gap: 2, fixed: 0.03, rigid: 0.01, curve: 0.45, curveArea: 0.2, mid: 40, midCount: 6, band: 0.15, poke: 0.6, over: 1.2, ...opts.tol };
  const seams = { neckD: COLLAR, headU: -0.6, jawBand: 0.2, tailD: 1.0, ...opts.seams }; // the seam list's bands, in head radii (spec 12)
  const rules = {};
  for (const [id, name] of [[1, 'Snakes never mix'], [2, 'Crossing itself: nearer the head on top'], [3, 'Nothing passes through'], [4, 'Seams never open or wander'], [5, 'Fixed Parts stay put on the head'], [6, 'The upper head opens on the hinge, as one piece'], [7, 'Smooth outline'], [8, 'Pattern drawn whole'], [9, 'Head box']]) {
    rules[id] = { id, name, frames: 0, checked: 0, worst: 0, examples: [], notes: new Set(), scenes: {}, kinds: {} };
  }
  const bands = { neckD: 0, headU: -9, jawBand: 0, tailD: 0 };
  const S = createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin: M.skin, breaks: M.breaks, probe: M.fade ? { ...probe, body: '#define FADE\n' + probe.body } : probe });
  const model = headModel(skins[M.skin].skin);
  const posed = new Float32Array(model.P.length);
  let frames = 0;
  for (const scene of SCENES.filter((s) => !opts.scenes || opts.scenes.includes(s.name))) {
    const snakes = scene.snakes();
    const order = snakes.map((s, i) => i).sort((a, b) => snakes[a].prio - snakes[b].prio); // back to front
    const views = snakes.map(() => S.view());
    for (const k of order) snakeLayer.addChild(views[k].c);
    views.forEach((v, i) => { v.u.probe.uniforms.uSnake = i + 1; v.jaw.visible = true; });
    S.order(order.map((k) => views[k]));
    for (const v of views) {
      const u = v.u;
      if (M.oneSlice) { u.bodyD.uniforms.uSlice = u.headD.uniforms.uSlice = 0.5; u.jawFarD.uniforms.uSlice = 0.96; }
    }
    // the lab's jaw: drawn once, in color, in its own Snake's depth slice
    const labJaw = () => { if (M.labJaw) for (const v of views) for (const k of ['uSlice', 'uHalf', 'uSpan', 'uRefY']) v.u.jawFarD.uniforms[k] = v.u.headD.uniforms[k]; };
    const zoom = scene.zoom || 2.2, steps = Math.round(scene.secs * 60);
    const closedJaw = [];
    for (let f = 0; f < steps; f++) {
      snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
      labJaw();
      if (f % opts.every) continue;
      frames++;
      const cam = scene.cam ? scene.cam(snakes) : [snakes[0].x, snakes[0].y];
      world.scale.set(zoom);
      world.position.set(W / 2 - cam[0] * zoom, H / 2 - cam[1] * zoom);
      // the ids first, whole; the other pictures only inside the box round the Snakes
      render(views, 2, false); grab(pics.IF); setBox(pics.IF);
      render(views, 1, false); grabBox(pics.C, FLOOR);
      render(views, 3, false); grabBox(pics.DF);
      render(views, 2, true); grabBox(pics.IB);
      render(views, 3, true); grabBox(pics.DB);
      if (opts.dump && f >= opts.dumpAt) return Object.fromEntries(Object.entries(pics).map(([k, P]) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const A = new Uint8ClampedArray(P); for (let i = 3; i < A.length; i += 4) A[i] = 255; if (k !== 'C') for (let i = 0; i < A.length; i += 4) { A[i] *= 60; A[i + 1] *= 20; } c.getContext('2d').putImageData(new ImageData(A, W, H), 0, 0); return [k, c.toDataURL()]; }));
      const where = { scene: scene.name, t: +(f / 60).toFixed(2), cam, zoom };
      const info = snakes.map((s, i) => {
        const v = views[i], hu = v.u.head.uniforms;
        return { x: s.x, y: s.y, ha: v.ha, HZ: v.HZ, hr: v.hr, r: s.r, th: v.open * MOUTH_ANGLE, tip: v.tip || 0, n: v.n, tail: [v.X[v.n - 1], v.Y[v.n - 1]], tailEnd: !!v.meshes.tail, back: !!v.meshes.back && v.pieces.length > 0, spine: { X: v.X, Y: v.Y, Z: v.Z, Rr: v.Rr, D: v.D }, prio: s.prio, collar: v.hr * COLLAR,
          look: [Float32Array.from(hu.uLookL), Float32Array.from(hu.uLookR), Float32Array.from(hu.uEyeC)] };
      });
      info.bendOld = !!M.breaks?.bendOld;
      checkFrame(where, info, rules, tol, bands, closedJaw, seams, model, posed);
    }
    for (const v of views) { snakeLayer.removeChild(v.c); jawLayer.removeChild(v.meshes.jaw); }
  }
  shadowLayer.removeChildren();
  const secs = (performance.now() - t0) / 1000;
  // the Parts library's fixed Parts (each meets its piece of the head, or a tail end the tail's tip, at a fixed seam):
  // every Part but the snouts, which are the head itself (PART_IDS leaves out the checker's own test Parts)
  const fixedParts = PART_IDS.filter((id) => !SNOUTS.includes(id));
  return { model: opts.model, label: M.label, fixedParts, rule: M.rule ?? null, kind: M.kind ?? null, frames, secs: +secs.toFixed(1), bands, seams, rules: Object.values(rules).map((r) => ({ ...r, notes: [...r.notes].slice(0, 6), worst: +r.worst.toFixed(3) })) };
};

// ---- the checks on one frame
function checkFrame(where, info, rules, tol, bands, closedJaw, seams, model, posed) {
  const { IF, DF, IB, C } = pics;
  const zoom = where.zoom, [camx, camy] = where.cam;
  // screen and world: the model draws (x, y, z) at (x, y − K z); the depth picture holds y K + z
  const toWorld = (px, py, vd) => {
    const X = camx + (px - W / 2) / zoom, Y = camy + (py - H / 2) / zoom;
    const y = (Y + K * vd) / (1 + K * K);
    return [X, y, vd - y * K];
  };
  const toScreen = (x, y, z) => [W / 2 + (x - camx) * zoom, H / 2 + (y - K * z - camy) * zoom];
  // a world point in the head's own frame, in head radii: the heading and the tip undone
  const headFrame = (sn, x, y, z) => {
    const h = info[sn - 1], ca = Math.cos(h.ha), sa = Math.sin(h.ha), dx = x - h.x, dy = y - h.y;
    const u = (dx * ca + dy * sa) / h.hr, v = (-dx * sa + dy * ca) / h.hr, w = (z - h.HZ) / h.hr;
    const c = Math.cos(h.tip), s = Math.sin(h.tip), du = u - TIP_PIVOT;
    return [TIP_PIVOT + du * c + w * s, v, -du * s + w * c];
  };
  const marks = {};
  const kinds = {}; // rule → the kinds of fault this frame (the note without its numbers), counted once a frame
  const fail = (rule, x, y, note, value = 1) => {
    (marks[rule] ??= []).push([x, y, note]); rules[rule].notes.add(note); rules[rule].worst = Math.max(rules[rule].worst, value);
    (kinds[rule] ??= new Set()).add(note.replace(/-?\d+(\.\d+)?/g, '#'));
  };
  const px = (i) => [(i / 4) % W, Math.floor(i / 4 / W)];

  // rules 1 and 2: what is in front against what is behind
  for (let i = 0; i < W * H * 4; i += 4) {
    const a = IF[i], b = IB[i];
    if (!a || !b) continue;
    const pa = IF[i + 1], pb = IB[i + 1];
    if (a !== b) {
      const A = info[a - 1], B = info[b - 1];
      const jawOver = (pa === 4 || pa === 5 || pa === 7) && pb === 1;
      const bodyOverJaw = pa === 1 && (pb === 4 || pb === 5 || pb === 7);
      if (jawOver) fail(1, ...px(i), `Snake ${a}'s lower jaw over Snake ${b}'s body`);
      else if (A.prio < B.prio && !bodyOverJaw) fail(1, ...px(i), `Snake ${a} (${PART_NAMES[pa]}) over Snake ${b} (${PART_NAMES[pb]}), which is drawn on top`);
    } else if (pa === 1 && pb === 1) {
      const da = dOf(IF, i), db = dOf(IB, i);
      if (da - db > info[a - 1].r * 6) fail(2, ...px(i), `body ${Math.round(da)} from the head over body ${Math.round(db)}`);
    }
  }

  // rules 3 and 4: every boundary between two parts of one Snake
  const nearPart = (s, x, y, p, rad) => {
    for (let v = Math.max(0, y - rad); v <= Math.min(H - 1, y + rad); v++) for (let u = Math.max(0, x - rad); u <= Math.min(W - 1, x + rad); u++) { const k = (v * W + u) * 4; if (IF[k] === s && IF[k + 1] === p) return true; }
    return false;
  };
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const i = (y * W + x) * 4, a = IF[i];
    if (!a) continue;
    for (const j of [i + 4, i + W * 4]) {
      if (IF[j] !== a) continue; // the floor or another Snake: a silhouette (rule 1 looks after Snakes)
      const pa = IF[i + 1], pb = IF[j + 1];
      const r = info[a - 1].r, jump = Math.abs(depthOf(DF, i) - depthOf(DF, j)) > tol.depth * r;
      if (pa === 1 && pb === 1) {
        if (Math.abs(dOf(IF, i) - dOf(IF, j)) > r * 6 && !jump) fail(3, x, y, 'the body passes through itself');
        continue;
      }
      if (pa === pb || jump) continue;
      // a Part on the back stands on the body: whether it passes through another stretch is checked in 3D, below
      if ((pa === BACK && pb === 1) || (pa === 1 && pb === BACK)) continue;
      // a tail end meets the body only at its fixed seam, at the tail's tip
      if ((pa === TAIL && pb === 1) || (pa === 1 && pb === TAIL)) {
        const h = info[a - 1], [wx, wy] = toWorld(x, y, depthOf(DF, i)), dt = Math.hypot(wx - h.tail[0], wy - h.tail[1]) / h.r;
        bands.tailD = Math.max(bands.tailD, dt);
        if (dt > seams.tailD + tol.band * 2) fail(3, x, y, `the tail end passes through the body ${dt.toFixed(1)} r from the tail's tip`, dt);
        continue;
      }
      // the two sides meet: it must be a seam of the seam list
      if ((UPPER(pa) && UPPER(pb)) || (JAW(pa) && JAW(pb))) continue;
      if ((UPPER(pa) && JAW(pb)) || (JAW(pa) && UPPER(pb))) { mouthLine(a, x, y, i); continue; }
      const [hp, hi, ni] = HEAD(pa) && pb === 1 ? [pa, i, j] : HEAD(pb) && pa === 1 ? [pb, j, i] : [0];
      if (hp) {
        const dn = dOf(IF, ni), h = info[a - 1];
        if (dn <= h.collar + 8) { // the head–neck seam: record the band on each side
          const nd = dn / h.hr, hu = headFrame(a, ...toWorld(...px(hi), depthOf(DF, hi)))[0];
          bands.neckD = Math.max(bands.neckD, nd); bands.headU = Math.max(bands.headU, hu);
          if (nd > seams.neckD + tol.band) fail(4, x, y, `the head–neck seam reaches ${nd.toFixed(2)} hr down the neck (band ${seams.neckD})`, nd - seams.neckD);
          if (hu > seams.headU + tol.band) fail(4, x, y, `the head–neck seam reaches u = ${hu.toFixed(2)} hr on the head (band to ${seams.headU})`, hu - seams.headU);
          continue;
        }
        fail(3, x, y, `the ${PART_NAMES[hp]} passes through the body ${Math.round(dn)} from the head`);
        continue;
      }
      const fx = PARENT[pa] ? [pa, pb] : PARENT[pb] ? [pb, pa] : null;
      if (fx && ((PARENT[fx[0]] === 'upper' && UPPER(fx[1])) || (PARENT[fx[0]] === 'jaw' && JAW(fx[1])))) continue;
      if (EYE_PARTS.includes(pa) && EYE_PARTS.includes(pb)) continue;
      // where a fixed Part, the upper head and the neck all meet: the corner of the head–neck seam (spec 12)
      if (fx && fx[1] === 1 && nearPart(a, x, y, 2, 1)) continue;
      fail(3, x, y, `the ${PART_NAMES[pa]} passes through the ${PART_NAMES[pb]}`);
    }
  }
  // the mouth line's band, measured on the jaw (which never moves) against where it is with the mouth shut
  function mouthLine(s, x, y, i) {
    const h = info[s - 1], [u, v, w] = headFrame(s, ...toWorld(x, y, depthOf(DF, i)));
    if (h.th < 0.02) { if ((closedJaw[s] ??= []).length < 4000) closedJaw[s].push([u, v, w]); return; }
    if (closedJaw[s]?.length > 20) {
      let e = 9;
      for (const q of closedJaw[s]) e = Math.min(e, Math.hypot(q[0] - u, q[1] - v, q[2] - w));
      e = Math.min(e, 1);
      bands.jawBand = Math.max(bands.jawBand, e);
      if (e > seams.jawBand + 0.1) fail(4, x, y, `the mouth line reaches ${e.toFixed(2)} hr from where it is with the mouth shut (band ${seams.jawBand})`, e);
    }
  }
  // a seam opening: something else showing between the upper head and the jaw behind the hinge
  const G = tol.gap;
  // only near the upper head or the jaw: elsewhere no pair can be one of each (the same pixels, far fewer of them)
  let hx0 = W, hy0 = H, hx1 = -1, hy1 = -1;
  for (let i = 0, p = 0; i < W * H * 4; i += 4, p++) { const q = IF[i + 1]; if (IF[i] && q >= 2 && q <= 5) { const x = p % W, y = (p / W) | 0; if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; if (y < hy0) hy0 = y; if (y > hy1) hy1 = y; } }
  const DIRS = [[1, 0], [0, 1]];
  for (let y = Math.max(G, hy0 - G); y < Math.min(H - G, hy1 + G + 1); y++) for (let x = Math.max(G, hx0 - G); x < Math.min(W - G, hx1 + G + 1); x++) {
    const s0 = IF[(y * W + x) * 4];
    for (const [dx, dy] of DIRS) {
      for (let k1 = 1; k1 <= G; k1++) for (let k2 = 1; k2 <= G; k2++) {
        const a = ((y - dy * k1) * W + (x - dx * k1)) * 4, b = ((y + dy * k2) * W + (x + dx * k2)) * 4, s = IF[a];
        if (!s || s !== IF[b] || s0 === s) continue;
        const pa = IF[a + 1], pb = IF[b + 1];
        if ((UPPER(pa) && JAW(pb)) || (JAW(pa) && UPPER(pb))) {
          const h = info[s - 1], [u] = headFrame(s, ...toWorld(x, y, h.y * K + h.HZ));
          if (u < HINGE) fail(4, x, y, 'the mouth opens behind the hinge');
        }
      }
    }
  }

  // rules 5, 6 and 9: the posed head model, in the head's own frame
  info.forEach((h) => {
    poseHead(model, h.th, ...h.look, posed, !!info.bendOld);
    const P = model.P, [sx, sy] = toScreen(h.x, h.y, h.HZ);
    const at = (A, q) => [A[q * 3], A[q * 3 + 1], A[q * 3 + 2]];
    // the upper head itself keeps its shape as it opens: every distance across it stays the same
    if (h.th > 0.02) {
      model.upperIdx ??= model.groups.filter((g) => !g.fixed && g.part === 1).flatMap((g) => { const o = [], st = Math.max(1, Math.floor((g.to - g.from) / 40)); for (let q = g.from; q < g.to; q += st) o.push(q); return o; });
      const U = model.upperIdx;
      let worst6 = 0;
      for (let i = 0; i < U.length; i++) for (let j = i + 1; j < U.length; j++) {
        const a1 = at(posed, U[i]), a2 = at(posed, U[j]), b1 = at(P, U[i]), b2 = at(P, U[j]);
        worst6 = Math.max(worst6, Math.abs(Math.hypot(a1[0] - a2[0], a1[1] - a2[1], a1[2] - a2[2]) - Math.hypot(b1[0] - b2[0], b1[1] - b2[1], b1[2] - b2[2])));
      }
      if (worst6 > tol.rigid) fail(6, sx, sy, `the upper head bends ${worst6.toFixed(2)} head radii as the mouth opens`, worst6);
    }
    for (const g of model.groups) {
      if (!g.fixed) continue;
      const name = PART_NAMES[g.id];
      let shape = 0;
      const n = g.to - g.from, step = Math.max(1, Math.floor(n / 12));
      for (let p = g.from; p < g.to; p += step) for (let q = p + step; q < g.to; q += step) {
        const a1 = at(posed, p), a2 = at(posed, q), b1 = at(P, p), b2 = at(P, q);
        shape = Math.max(shape, Math.abs(Math.hypot(a1[0] - a2[0], a1[1] - a2[1], a1[2] - a2[2]) - Math.hypot(b1[0] - b2[0], b1[1] - b2[1], b1[2] - b2[2])));
      }
      if (shape > tol.rigid) fail(5, sx, sy, `the ${name} changes shape (${shape.toFixed(3)} head radii)`, shape);
      // its seam: its vertices on or near its piece of the head, each paired with the nearest vertex there; a pupil
      // looking round moves on its eye, not on the head, so it has none
      g.seam ??= model.LK[g.from] ? [] : seamOf(model, g);
      let slide = 0;
      for (const [p, q, d0] of g.seam) { const a = at(posed, p), b = at(posed, q); slide = Math.max(slide, Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - d0)); }
      if (slide > tol.fixed) fail(5, sx, sy, `the ${name}'s seam moves on the head (${slide.toFixed(3)} head radii)`, slide);
      if (g.id >= 12) for (let p = g.from; p < g.to; p++) { // the head box is for Parts added on top: ears, a hat, a crest
        const [u, v, w] = at(posed, p), out = Math.hypot(u, v);
        if (out > 1.6) fail(9, sx, sy, `the ${name} reaches ${out.toFixed(2)} head radii out (most 1.6)`, out - 1.6);
        if (w > 1.3) fail(9, sx, sy, `the ${name} reaches ${w.toFixed(2)} head radii up (most 1.3)`, w - 1.3);
        if (u > 0.32) fail(9, sx, sy, `the ${name} reaches ahead of the eyes`, u - 0.32);
      }
    }
  });

  // rule 3 for a Part on the back: seen from above-ish it stands up steeply, so a pixel's neighbors can't say where it
  // goes into the body. Instead each of its pixels, as a point in the world, must not be over another stretch of its
  // own body (more than 6 r along it from where it stands) and higher than that stretch's underside by `poke` radii.
  // Folded flat under a stretch it still reaches a little into that stretch's tube, out of sight (the tubes of a
  // crossing overlap by 0.16 r); standing up under it, it shows through the top.
  info.forEach((h, k) => {
    if (!h.back) return;
    const s = k + 1, { X, Y, Z, Rr, D } = h.spine, r = h.r;
    for (let i = 0; i < W * H * 4; i += 4) {
      if (IF[i] !== s || IF[i + 1] !== BACK) continue;
      const [x, y] = px(i), [wx, wy, wz] = toWorld(x, y, depthOf(DF, i)), d = dOf(IF, i);
      const z0 = Z[Math.min(h.n - 1, Math.round(d / (D[1] - D[0])))]; // the body it stands on
      for (let q = 0; q < h.n; q++) {
        // a stretch passing over it: higher than the body it stands on (a stretch under that is the body's own concern)
        if (Math.abs(D[q] - d) < r * 6 || Z[q] < z0 + 0.5 * r || Math.hypot(wx - X[q], wy - Y[q]) > Rr[q] * tol.over) continue;
        const up = (wz - (Z[q] - TALL * Rr[q])) / r;
        if (up > tol.poke) { fail(3, x, y, `the back part passes through the body ${Math.round(D[q])} from the head`, up); break; }
      }
    }
  });

  // rule 7: no corners in the outline. A corner is where a disc can't roll: closing the Snake's shape with it fills an
  // inside corner, opening it cuts off an outside one. Leave out the head, the tail tip, and where the Snake crosses
  // itself or another Snake covers it.
  info.forEach((h, k) => {
    const s = k + 1, rho = tol.curve * h.r * zoom, rho2 = rho * rho;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let i = 0, p = 0; i < W * H * 4; i += 4, p++) if (IF[i] === s) { const x = p % W, y = (p / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0) return;
    const m = Math.ceil(rho * 3);
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
    const w = x1 - x0 + 1, hh = y1 - y0 + 1, at = (q) => ((y0 + ((q / w) | 0)) * W + x0 + (q % w)) * 4;
    const N = w * hh, mIn = new Uint8Array(N), mOut = new Uint8Array(N), mA = new Uint8Array(N), mB = new Uint8Array(N);
    for (let yy = 0, q = 0; yy < hh; yy++) for (let xx = 0, i = ((y0 + yy) * W + x0) * 4; xx < w; xx++, q++, i += 4) { const k = IF[i] === s ? 1 : 0; mIn[q] = k; mOut[q] = 1 - k; }
    const inS = (q) => mIn[q] === 1;
    const dIn = edt(w, hh, mIn);
    for (let q = 0; q < N; q++) mA[q] = dIn[q] <= rho2 ? 0 : 1;
    const closeD = edt(w, hh, mA);
    const dOut = edt(w, hh, mOut);
    for (let q = 0; q < N; q++) mB[q] = dOut[q] > rho2 ? 1 : 0;
    const openD = edt(w, hh, mB);
    let crossing = null, tailEnd = null; // only needed once some pixel could fail
    // a tail end is wider than the body, and a heart has a cleft: it meets the body at its seam, with a corner there
    const tailEndOf = () => edt(w, hh, (q) => { const i = at(q); return IF[i] === s && IF[i + 1] === TAIL; });
    // a Part on the back stands up out of the body's outline, with a corner where it meets the body
    let onBack = null;
    const onBackOf = () => edt(w, hh, (q) => { const i = at(q); return IF[i] === s && IF[i + 1] === BACK; });
    const crossingOf = () => edt(w, hh, (q) => { const i = at(q); return (IF[i] === s && IB[i] && (IB[i] !== s || (IB[i + 1] === 1 && IF[i + 1] === 1 && Math.abs(dOf(IF, i) - dOf(IB, i)) > h.r * 6))) || (IF[i] && IF[i] !== s); });
    const [hx, hy] = toScreen(h.x, h.y, h.HZ), [tx, ty] = toScreen(h.tail[0], h.tail[1], 0);
    const keepOut = (q) => {
      const x = x0 + (q % w), y = y0 + ((q / w) | 0);
      return x < 2 * rho || y < 2 * rho || x > W - 2 * rho || y > H - 2 * rho || Math.hypot(x - hx, y - hy) < 2.4 * h.hr * zoom || Math.hypot(x - tx, y - ty) < 4 * h.r * zoom || (h.tailEnd && (tailEnd ??= tailEndOf())[q] < (2 * rho) ** 2) || (h.back && (onBack ??= onBackOf())[q] < (2 * rho) ** 2) || (crossing ??= crossingOf())[q] < (2 * rho) ** 2;
    };
    // a gap between two stretches of body that pass close by: the disc can't get in, but that's no corner
    const betweenTwo = (cx, cy) => {
      const R = Math.ceil(2 * rho + 2);
      let lo = 1e9, hi = -1;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H || dx * dx + dy * dy > R * R) continue;
        const i = (y * W + x) * 4;
        if (IF[i] !== s || IF[i + 1] !== 1) continue;
        const d = dOf(IF, i);
        if (d < lo) lo = d;
        if (d > hi) hi = d;
      }
      return hi - lo > h.r * 6;
    };
    let deep = 0, ax = 0, ay = 0;
    const lim = tol.curveArea * rho; // only a corner deeper than this fails, so shallower ones aren't looked into
    for (let q = 0; q < w * hh; q++) {
      const inside = inS(q), closed = closeD[q] > rho2, opened = openD[q] <= rho2;
      let e = 0;
      if (closed && !inside && IF[at(q)] === 0) e = Math.sqrt(dIn[q]);
      else if (inside && !opened) e = Math.sqrt(dOut[q]);
      if (e > deep && e > lim && !keepOut(q) && !(e > 0 && !inside && betweenTwo(x0 + (q % w), y0 + ((q / w) | 0)))) { deep = e; ax = x0 + (q % w); ay = y0 + ((q / w) | 0); }
    }
    if (deep > lim) fail(7, ax, ay, `a corner in the outline (${deep.toFixed(1)} px deep, limit ${lim.toFixed(1)})`, deep / lim);
  });

  // rule 8: on the body, every pixel is one of the test Skin's own colors, except a pixel or two of smoothing where
  // two of them meet
  const pure = [TEST.back, TEST.stripe, TEST.belly];
  const which = (i) => { let best = -1, bd = tol.mid; pure.forEach((c, k) => { const d = Math.abs(C[i] - c[0]) + Math.abs(C[i + 1] - c[1]) + Math.abs(C[i + 2] - c[2]); if (d < bd) { bd = d; best = k; } }); return best; };
  let mid = 0, mx = 0, my = 0;
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = (y * W + x) * 4;
    if (IF[i + 1] !== 1 || which(i) >= 0) continue;
    let edge = false, seen = -1, touches = false;
    for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) {
      const j = i + (dy * W + dx) * 4;
      // the edge of another Snake, a head, or another stretch of this body (where it crosses itself): the texture's
      // own smoothing is squeezed there, so it is no fault of the pattern
      if (IF[j] !== IF[i] || IF[j + 1] !== 1 || Math.abs(dOf(IF, j) - dOf(IF, i)) > info[IF[i] - 1].r * 6) { touches = true; continue; }
      const k = which(j);
      if (k >= 0 && seen >= 0 && k !== seen) { edge = true; break; }
      if (k >= 0) seen = k;
    }
    if (edge || touches) continue;
    mid++; mx = x; my = y;
  }
  if (mid > tol.midCount) fail(8, mx, my, `${mid} body pixels part way between two of the pattern's colors`, mid);

  for (const [rule, list] of Object.entries(marks)) {
    const r = rules[rule];
    r.frames++;
    r.scenes[where.scene] = (r.scenes[where.scene] || 0) + 1;
    r.kinds ??= {};
    for (const k of kinds[rule]) { const e = (r.kinds[k] ??= { frames: 0, scenes: {} }); e.frames++; e.scenes[where.scene] = (e.scenes[where.scene] || 0) + 1; }
    // pictures: the first frame of each kind of fault, up to 6
    for (const k of kinds[rule]) {
      if (r.examples.length >= 6 || r.examples.some((e) => e.kind === k)) continue;
      const mine = list.filter((m) => m[2].replace(/-?\d+(\.\d+)?/g, '#') === k);
      r.examples.push({ scene: where.scene, t: where.t, kind: k, note: mine[0][2], count: mine.length, image: snapshot(mine) });
    }
  }
  for (const r of Object.values(rules)) r.checked++;
}

// a fixed Part's seam: its vertices on or inside its piece of the head, each paired with the nearest vertex there
function seamOf(m, g) {
  const out = [];
  for (let p = g.from; p < g.to; p++) {
    let best = -1, bd = 1e9;
    for (const h of m.groups) {
      if (h.fixed || h.part !== g.part) continue;
      for (let q = h.from; q < h.to; q++) {
        const d = Math.hypot(m.P[p * 3] - m.P[q * 3], m.P[p * 3 + 1] - m.P[q * 3 + 1], m.P[p * 3 + 2] - m.P[q * 3 + 2]);
        if (d < bd) { bd = d; best = q; }
      }
    }
    if (bd < 0.12) out.push([p, best, bd]);
  }
  return out;
}

// a picture for the report: the test Skin as drawn and, beside it, the parts (the body darker the farther from the
// head), cropped round the first fault and zoomed 2×, every fault ringed
function snapshot(list) {
  const c = document.createElement('canvas');
  c.width = 726; c.height = 270;
  const g = c.getContext('2d');
  const tmp = document.createElement('canvas');
  tmp.width = W; tmp.height = H;
  tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pics.C), W, H), 0, 0);
  const [fx, fy] = list[0];
  const x0 = Math.round(Math.max(0, Math.min(W - 180, fx - 90))), y0 = Math.round(Math.max(0, Math.min(H - 135, fy - 67)));
  g.imageSmoothingEnabled = false;
  g.drawImage(tmp, x0, y0, 180, 135, 0, 0, 360, 270);
  const id = new ImageData(180, 135);
  for (let y = 0; y < 135; y++) for (let x = 0; x < 180; x++) {
    const i = ((y0 + y) * W + x0 + x) * 4, o = (y * 180 + x) * 4, part = pics.IF[i + 1], col = PC[part] || [128, 128, 128];
    const k = part === 1 ? Math.max(0.35, 1 - pics.IF[i + 2] / 60) : 1;
    id.data[o] = col[0] * k; id.data[o + 1] = col[1] * k; id.data[o + 2] = col[2] * k; id.data[o + 3] = 255;
  }
  const t2 = document.createElement('canvas');
  t2.width = 180; t2.height = 135;
  t2.getContext('2d').putImageData(id, 0, 0);
  g.drawImage(t2, 0, 0, 180, 135, 366, 0, 360, 270);
  g.strokeStyle = '#ff00ff';
  g.lineWidth = 2;
  const seen = [];
  for (const [x, y] of list) {
    if (seen.some(([a, b]) => Math.hypot(a - x, b - y) < 8)) continue;
    seen.push([x, y]);
    if (seen.length > 40) break;
    for (const ox of [0, 366]) { g.beginPath(); g.arc(ox + (x - x0) * 2, (y - y0) * 2, 7, 0, Math.PI * 2); g.stroke(); }
  }
  return c.toDataURL('image/png');
}

window.__ready = true;
