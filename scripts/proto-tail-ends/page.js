// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE, issue 267 (tail ends), not for merging: draws the game's model with a tail end, lit as in the game, at
// chosen moments of scripted scenes. window.__shot(o) gives a PNG data URL.

import { Application, Container, Graphics } from 'pixi.js';
import { createMeshSnakes } from '../../src/app/mesh3d.js';
import { loadSkins } from '../../src/app/skin-folders.js';
import { SCENES as CHECK, DT, scripted } from '../parts-check/scenes.js';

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
  { name: 'right', secs: 3, snakes: () => [scripted({ L: 40, script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
  { name: 'up', secs: 3, snakes: () => [scripted({ L: 40, angle: -Math.PI / 2, script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
  { name: 'down', secs: 3, snakes: () => [scripted({ L: 40, angle: Math.PI / 2, script: (t) => ({ turn: 0.15 * Math.sin(t * 2) }) })] },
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
window.__shot = async ({ skin = 'plain', tail = null, scene, t, cam = 'tail', zoom = 2.6, color = null }) => {
  const key = JSON.stringify([skin, tail]);
  app.stage.removeChildren();
  const world = new Container(), shadowLayer = new Container(), jawLayer = new Container(), snakeLayer = new Container();
  const dots = new Graphics();
  for (let x = -3000; x < 3000; x += 60) for (let y = -3000; y < 3000; y += 60) dots.circle(x, y, 1.6);
  dots.fill({ color: 0xffffff, alpha: 0.07 });
  world.addChild(dots, shadowLayer, jawLayer, snakeLayer);
  app.stage.addChild(world);
  const S = createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin: skin, tail });
  const sc = SCENES.find((s) => s.name === scene);
  const snakes = sc.snakes();
  if (color != null) for (const s of snakes) s.color = color;
  const order = snakes.map((s, i) => i).sort((a, b) => snakes[a].prio - snakes[b].prio);
  const views = snakes.map(() => S.view());
  for (const k of order) snakeLayer.addChild(views[k].c);
  for (const v of views) v.jaw.visible = true;
  S.order(order.map((k) => views[k]));
  const steps = Math.round(t * 60);
  for (let f = 0; f <= steps; f++) snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
  const v = views[0], s = snakes[0];
  const c = cam === 'head' ? [s.x, s.y] : cam === 'mid' ? [(s.x + v.X[v.n - 1]) / 2, (s.y + v.Y[v.n - 1]) / 2] : Array.isArray(cam) ? cam : [v.X[v.n - 1], v.Y[v.n - 1] - 10];
  world.scale.set(zoom);
  world.position.set(W / 2 - c[0] * zoom, H / 2 - c[1] * zoom);
  app.render();
  void key;
  return app.canvas.toDataURL('image/png');
};
window.__ready = true;
// the biggest turn of the tail end from one frame to the next, in degrees, over a whole scene
window.__spin = ({ scene, tail }) => {
  const S = createMeshSnakes({ shadowLayer: new Container(), jawLayer: new Container(), skins, playerSkin: 'plain', tail });
  const sc = SCENES.find((s) => s.name === scene), snakes = sc.snakes(), views = snakes.map(() => S.view());
  S.order(views);
  let last = null, lastP = null, worst = 0, worstP = 0, at = 0;
  for (let f = 0; f < sc.secs * 60; f++) {
    snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
    const u = views[0].tailU.uniforms, a = u.uTail[2], p = u.uTail2[1];
    if (last != null) {
      const d = Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last))) * 57.3;
      if (d > worst) { worst = d; at = f / 60; }
      worstP = Math.max(worstP, Math.abs(p - lastP) * 57.3);
    }
    last = a; lastP = p;
  }
  return { scene, worst: +worst.toFixed(1), at: +at.toFixed(2), worstPitch: +worstP.toFixed(1) };
};
// a scene filmed: every `every` steps, a JPEG of the camera on the Player's Snake's middle (or its tail)
window.__film = ({ skin = 'plain', tail, scene, color = null, every = 2, zoom = 1.8, cam = 'mid', secs = null }) => {
  app.stage.removeChildren();
  const world = new Container(), shadowLayer = new Container(), jawLayer = new Container(), snakeLayer = new Container();
  const dots = new Graphics();
  for (let x = -3000; x < 3000; x += 60) for (let y = -3000; y < 3000; y += 60) dots.circle(x, y, 1.6);
  dots.fill({ color: 0xffffff, alpha: 0.07 });
  world.addChild(dots, shadowLayer, jawLayer, snakeLayer);
  app.stage.addChild(world);
  const S = createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin: skin, tail });
  const sc = SCENES.find((s) => s.name === scene), snakes = sc.snakes();
  if (color != null) for (const s of snakes) s.color = color;
  const views = snakes.map(() => S.view());
  for (const v of views) { snakeLayer.addChild(v.c); v.jaw.visible = true; }
  S.order(views);
  const out = [];
  let c = null;
  for (let f = 0; f < (secs ?? sc.secs) * 60; f++) {
    snakes.forEach((s, i) => { s.step(DT); S.step(views[i], s.want, DT); S.draw(views[i], s, DT); });
    if (f % every) continue;
    const v = views[0], s = snakes[0];
    const want = cam === 'tail' ? [v.X[v.n - 1], v.Y[v.n - 1]] : [(s.x + v.X[v.n - 1]) / 2, (s.y + v.Y[v.n - 1]) / 2];
    c = c ? [c[0] + (want[0] - c[0]) * 0.1, c[1] + (want[1] - c[1]) * 0.1] : want;
    world.scale.set(zoom);
    world.position.set(W / 2 - c[0] * zoom, H / 2 - c[1] * zoom);
    app.render();
    out.push(app.canvas.toDataURL('image/jpeg', 0.9));
  }
  return out;
};
