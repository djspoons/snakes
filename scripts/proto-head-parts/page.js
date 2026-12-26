// PROTOTYPE (issue 268, throwaway): draws a Skin on the game's model, lit as in the game, in a few poses, and hands
// back each picture. run.mjs opens it.
import { Application, Container } from 'pixi.js';
import { createMeshSnakes } from '../../src/app/mesh3d.js';
import { loadSkins } from '../../src/app/skin-folders.js';
import { scripted, DT } from '../parts-check/scenes.js';

const W = 900, H = 900;
const app = new Application();
await app.init({ width: W, height: H, background: 0x0f1626, antialias: true, depth: true, resolution: 1, preference: 'webgl', preserveDrawingBuffer: true, autoStart: false });
app.ticker.stop();
document.body.appendChild(app.canvas);
const world = new Container(), shadowLayer = new Container(), jawLayer = new Container(), snakeLayer = new Container();
world.addChild(shadowLayer, jawLayer, snakeLayer);
app.stage.addChild(world);
const skins = await loadSkins();
const deg = (d) => (d * Math.PI) / 180;
const chomp = (t, every, len = 0.35, from = 0) => t > from && (t - from) % every < len;
const once = (t, at) => t <= at && t + DT > at;

// each pose: a Snake, how long it runs, the zoom and where the camera looks from the head
export const POSES = {
  toward: { L: 60, angle: deg(90), secs: 1.2, zoom: 8, script: () => ({}) },
  big: { L: 60, angle: deg(120), secs: 1.2, zoom: 9, script: () => ({}) },
  openbig: { L: 60, angle: deg(150), secs: 1.6, zoom: 10, script: (t) => ({ want: t > 1.0 }) },
  shutbig: { L: 60, angle: deg(150), secs: 1.6, zoom: 10, script: () => ({}) },
  rightbig: { L: 60, angle: deg(0), secs: 1.2, zoom: 9, script: () => ({}) },
  openside: { L: 60, angle: deg(0), secs: 1.6, zoom: 9, script: (t) => ({ want: t > 1.0 }) },
  awaybig: { L: 60, angle: deg(-60), secs: 1.2, zoom: 11, script: () => ({}) },
  right: { L: 60, angle: deg(0), secs: 1.2, zoom: 8, script: () => ({}) },
  away: { L: 60, angle: deg(-90), secs: 1.2, zoom: 8, script: () => ({}) },
  quarter: { L: 60, angle: deg(150), secs: 1.2, zoom: 8, script: (t) => ({ want: t > 0.8 }) },
  open: { L: 60, angle: deg(30), secs: 1.2, zoom: 8, script: (t) => ({ want: t > 0.8 }) },
  turn: { L: 60, angle: deg(0), secs: 1.5, zoom: 5.5, script: (t) => ({ turn: t > 0.4 ? 1 : 0 }) },
  bounce: { L: 60, angle: deg(-30), secs: 0.72, zoom: 5.5, script: (t) => ({ bounce: once(t, 0.5) ? deg(90) : 0 }) },
  cross: { L: 60, angle: deg(0), secs: 3.0, zoom: 4.5, script: (t) => ({ turn: t > 0.6 && t < 3.3 ? -1 : 0 }) },
  game: { L: 120, angle: deg(0), secs: 6, zoom: 2.6, script: (t) => ({ turn: t < 1 ? 0.2 : t < 3.8 ? 1 : -0.3, want: chomp(t, 1.4, 0.3, 1) }) },
};

window.__shoot = async (skin, pose) => {
  const P = POSES[pose];
  const S = createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin: skin });
  const s = scripted({ L: P.L, angle: P.angle, script: P.script });
  const v = S.view();
  snakeLayer.addChild(v.c);
  S.order([v]);
  const steps = Math.round(P.secs * 60);
  for (let f = 0; f < steps; f++) { s.step(DT); S.step(v, s.want, DT); S.draw(v, s, DT); }
  // centre on the head, raised as drawn
  const cam = [s.x, s.y - 0.65 * (v.HZ ?? 0)];
  world.scale.set(P.zoom);
  world.position.set(W / 2 - cam[0] * P.zoom, H / 2 - cam[1] * P.zoom);
  app.renderer.render(app.stage);
  S.draw(v, s, 1e-6); // again, now the camera has moved
  app.renderer.render(app.stage);
  console.log('POS', pose, s.x.toFixed(1), s.y.toFixed(1), v.X?.[0]?.toFixed(1), v.Y?.[0]?.toFixed(1), v.HZ, app.canvas.width);
  const url = app.canvas.toDataURL('image/png');
  snakeLayer.removeChildren(); jawLayer.removeChildren(); shadowLayer.removeChildren();
  return url;
};
window.__ready = true;
