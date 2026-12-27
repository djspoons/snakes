// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE, issue 270 (a fin and spikes), not for merging: draws the game's model with Parts on its back, lit as in the game, at
// chosen moments of scripted scenes. window.__shot(o) gives a PNG data URL.

import { Application, Container, Graphics } from 'pixi.js';
import { createMeshSnakes, PROTO_FIN } from '../../src/app/mesh3d.js';
import { loadSkins } from '../../src/app/skin-folders.js';
import { SCENES as CHECK, DT, scripted } from '../parts-check/scenes.js';
import { bodyLength } from '../../src/logic/rules.js';

const W = 520, H = 420;
const app = new Application();
await app.init({ width: W, height: H, background: 0x07090d, antialias: true, depth: true, resolution: 2, preference: 'webgl', preserveDrawingBuffer: true, autoStart: false });
app.ticker.stop();
document.body.appendChild(app.canvas);
const skins = await loadSkins();
const deg = (d) => (d * Math.PI) / 180;
const once = (t, at) => t <= at && t + DT > at;
const SCENES = [
  ...CHECK,
  { name: 'right', secs: 3, snakes: () => [scripted({ L: 60, script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
  { name: 'diag', secs: 3, snakes: () => [scripted({ L: 60, angle: deg(-35), script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
  { name: 'up', secs: 3, snakes: () => [scripted({ L: 60, angle: -Math.PI / 2, script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
  { name: 'down', secs: 3, snakes: () => [scripted({ L: 60, angle: Math.PI / 2, script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
  { name: 'small', secs: 3, snakes: () => [scripted({ L: 10, angle: deg(-30), script: (t) => ({ turn: 0.4 * Math.sin(t * 2) }) })] },
  { name: 'big', secs: 4, snakes: () => [scripted({ L: 200, angle: deg(-30), script: (t) => ({ turn: 0.3 * Math.sin(t * 1.3) }) })] },
  { name: 'bounce-tail', secs: 3, snakes: () => [scripted({ L: 20, script: (t) => ({ bounce: once(t, 0.2) ? deg(90) : 0 }) })] },
  { name: 'tour', secs: 7, snakes: () => [scripted({ L: 30, script: (t) => ({
    turn: t < 0.6 ? 0 : t < 1.6 ? 1 : t < 2.2 ? 0 : t < 2.3 ? 0 : t < 3.6 ? -1 : t < 4.8 ? 0.6 * Math.sin((t - 3.6) * 6) : -1,
    bounce: once(t, 2.2) ? deg(90) : 0 }) })] },
  // (its script's clock runs 1.6 × as fast: it opens its mouth 0.3 s before its head reaches the tail's hit area, at about 1.53 s, as the game would)
  // a bigger Bot (orange) catches the Player's small Snake from behind, faster (as with Boost)
  { name: 'attack', secs: 3.5, snakes: () => [
    scripted({ L: 25, x: 0, y: 0, prio: 2, script: (t) => ({ turn: 0.12 * Math.sin(t * 2) }) }),
    fast(scripted({ L: 70, x: -420, y: 0, prio: 1, script: (t) => ({ want: t > 2.45 }) }), 1.6),
  ] },
  { name: 'attack-longer-on-top', secs: 3.5, snakes: () => [
    scripted({ L: 25, x: 0, y: 0, prio: 1, script: (t) => ({ turn: 0.12 * Math.sin(t * 2) }) }),
    fast(scripted({ L: 70, x: -420, y: 0, prio: 2, script: (t) => ({ want: t > 2.45 }) }), 1.6),
  ] },
  // a tight turn: round as tight as it can go, for the bend
  { name: 'tight', secs: 4, snakes: () => [scripted({ L: 60, script: (t) => ({ turn: t < 0.3 ? 0 : 1 }) })] },
  // a longer Bot crosses over the Player's Snake, and a shorter one under it
  { name: 'over', secs: 4, snakes: () => [
    scripted({ L: 60, x: 0, y: 0, prio: 2, script: (t) => ({ turn: 0.1 * Math.sin(t * 2) }) }),
    (() => { const b = scripted({ L: 120, x: 150 * 2.8 - 0.36 * bodyLength(60), y: -420, angle: Math.PI / 2, prio: 1, script: () => ({}) }); b.isPlayer = false; b.color = 0xff8c42; return b; })(),
  ] },
  { name: 'under', secs: 4, snakes: () => [
    scripted({ L: 60, x: 0, y: 0, prio: 0, script: (t) => ({ turn: 0.1 * Math.sin(t * 2) }) }),
    (() => { const b = scripted({ L: 120, x: 150 * 2.8 - 0.36 * bodyLength(60), y: -420, angle: Math.PI / 2, prio: 2, script: () => ({}) }); b.isPlayer = false; b.color = 0xff8c42; return b; })(),
  ] },
  // two 90° Bounces close together (a U-turn), then turning hard back across its own body
  { name: 'u-turn', secs: 4, snakes: () => [scripted({ L: 60, script: (t) => ({ bounce: once(t, 0.5) || once(t, 0.75) ? deg(90) : 0, turn: t > 0.8 ? 1 : 0 }) })] },
  { name: 'u-turn-out', secs: 4, snakes: () => [scripted({ L: 60, script: (t) => ({ bounce: once(t, 0.5) || once(t, 0.75) ? deg(90) : 0, turn: t > 0.8 ? -1 : 0 }) })] },
  ...[10, 25, 60, 200].map((L) => ({ name: `size-${L}`, secs: 3, snakes: () => [scripted({ L, angle: deg(-25), script: (t) => ({ turn: 0.2 * Math.sin(t * 2), want: t > 1.6 && t < 2.2 }) })] })),
  { name: 'tail-under', secs: 5, snakes: () => [scripted({ L: 40, script: (t) => ({ turn: t < 0.2 ? 0 : 1 }) })] },
];

// a Bot, moving `k` × as fast: its steps run k × as often
function fast(s, k) {
  const step = s.step;
  let owe = 0;
  s.isPlayer = false;
  s.color = 0xff8c42;
  s.step = (dt) => { owe += k; while (owe >= 1) { step(dt); owe -= 1; } };
  return s;
}
const cache = new Map();
window.__shot = async ({ skin = 'plain', back = null, scene, t, cam = 'tail', zoom = 2.6, color = null, finw = 0.5 }) => {
  PROTO_FIN.T = finw;
  const key = JSON.stringify([skin, back]);
  app.stage.removeChildren();
  const world = new Container(), shadowLayer = new Container(), jawLayer = new Container(), snakeLayer = new Container();
  const dots = new Graphics();
  for (let x = -3000; x < 3000; x += 60) for (let y = -3000; y < 3000; y += 60) dots.circle(x, y, 1.6);
  dots.fill({ color: 0xffffff, alpha: 0.07 });
  world.addChild(dots, shadowLayer, jawLayer, snakeLayer);
  app.stage.addChild(world);
  const S = createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin: skin, back });
  const sc = SCENES.find((s) => s.name === scene);
  const snakes = sc.snakes();
  if (color != null) for (const s of snakes) if (s.isPlayer) s.color = color;
  const order = snakes.map((s, i) => i).sort((a, b) => snakes[a].prio - snakes[b].prio);
  const views = snakes.map(() => S.view());
  for (const k of order) snakeLayer.addChild(views[k].c);
  for (const v of views) v.jaw.visible = true;
  S.order(order.map((k) => views[k]));
  const steps = Math.round(t * 60);
  for (let f = 0; f <= steps; f++) snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
  const v = views[0], s = snakes[0];
  const c = cam === 'head' ? [s.x, s.y] : cam?.frac != null ? [v.X[Math.round((v.n - 1) * cam.frac)], v.Y[Math.round((v.n - 1) * cam.frac)] - 25] : cam === 'fin' ? [v.X[Math.round(v.n * 0.36)], v.Y[Math.round(v.n * 0.36)] - 20] : cam === 'mid' ? [(s.x + v.X[v.n - 1]) / 2, (s.y + v.Y[v.n - 1]) / 2] : Array.isArray(cam) ? cam : [v.X[v.n - 1], v.Y[v.n - 1] - 10];
  world.scale.set(zoom);
  world.position.set(W / 2 - c[0] * zoom, H / 2 - c[1] * zoom);
  app.render();
  void key;
  return app.canvas.toDataURL('image/png');
};
window.__ready = true;
// a scene filmed: every `every` steps, a JPEG of the camera on the Player's Snake's middle (or its tail)
window.__film = ({ skin = 'plain', back = null, scene, color = null, every = 2, zoom = 1.8, cam = 'mid', secs = null }) => {
  app.stage.removeChildren();
  const world = new Container(), shadowLayer = new Container(), jawLayer = new Container(), snakeLayer = new Container();
  const dots = new Graphics();
  for (let x = -3000; x < 3000; x += 60) for (let y = -3000; y < 3000; y += 60) dots.circle(x, y, 1.6);
  dots.fill({ color: 0xffffff, alpha: 0.07 });
  world.addChild(dots, shadowLayer, jawLayer, snakeLayer);
  app.stage.addChild(world);
  const S = createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin: skin, back });
  const sc = SCENES.find((s) => s.name === scene), snakes = sc.snakes();
  if (color != null) for (const s of snakes) if (s.isPlayer) s.color = color;
  const views = snakes.map(() => S.view());
  for (const v of views) { snakeLayer.addChild(v.c); v.jaw.visible = true; }
  S.order(views);
  const out = [];
  let c = null;
  for (let f = 0; f < (secs ?? sc.secs) * 60; f++) {
    snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
    if (f % every) continue;
    const v = views[0], s = snakes[0];
    const want = cam?.frac != null ? [v.X[Math.round((v.n - 1) * cam.frac)], v.Y[Math.round((v.n - 1) * cam.frac)]] : cam === 'tail' ? [v.X[v.n - 1], v.Y[v.n - 1]] : [(s.x + v.X[v.n - 1]) / 2, (s.y + v.Y[v.n - 1]) / 2];
    c = c ? [c[0] + (want[0] - c[0]) * 0.1, c[1] + (want[1] - c[1]) * 0.1] : want;
    world.scale.set(zoom);
    world.position.set(W / 2 - c[0] * zoom, H / 2 - c[1] * zoom);
    app.render();
    out.push(app.canvas.toDataURL('image/jpeg', 0.9));
  }
  return out;
};
// the CPU time of drawing `count` Snakes of Length L for 120 frames, in ms a frame, with and without the back Parts
window.__cost = ({ back, count = 30, L = 60 }) => {
  const S = createMeshSnakes({ shadowLayer: new Container(), jawLayer: new Container(), skins, playerSkin: 'plain', back });
  const snakes = Array.from({ length: count }, (_, i) => scripted({ L, x: (i % 6) * 400, y: Math.floor(i / 6) * 400, script: (t) => ({ turn: Math.sin(t * 2 + i) }) }));
  const views = snakes.map(() => S.view());
  S.order(views);
  for (let f = 0; f < 30; f++) snakes.forEach((s, i) => { s.step(DT); S.draw(views[i], s, DT); });
  const t0 = performance.now();
  for (let f = 0; f < 120; f++) snakes.forEach((s, i) => { s.step(DT); S.draw(views[i], s, DT); });
  return +((performance.now() - t0) / 120).toFixed(2);
};
// each step of a scene: the most any piece of the Player's back is folded (radians), and where the first folded one is
window.__folds = ({ back, scene }) => {
  const S = createMeshSnakes({ shadowLayer: new Container(), jawLayer: new Container(), skins, playerSkin: 'plain', back });
  const sc = SCENES.find((x) => x.name === scene), snakes = sc.snakes(), views = snakes.map(() => S.view());
  S.order(views);
  const out = [];
  for (let f = 0; f < sc.secs * 60; f++) {
    snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
    const bf = views[0].bfold ?? [];
    let m = 0, k = -1;
    bf.forEach((a, i) => { if (a > 0.05 && k < 0) k = i; if (a > m) m = a; });
    out.push({ t: +((f + 1) / 60).toFixed(3), fold: +m.toFixed(2), piece: k });
  }
  return out;
};
