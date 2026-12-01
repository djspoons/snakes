// PROTOTYPE entry: wires the headless game logic (sim.js), touch input, the PixiJS renderer and the DOM overlay.

import { createRenderer } from './render.js';
import { createWorld, step, start, SIM_DT } from './sim.js';
import { Input } from './input.js';
import { fromSearch } from './config.js';
import { createUI } from './ui.js';

const cfg = fromSearch(location.search);
const R = await createRenderer(document.getElementById('game'));
const input = new Input(R.app.canvas, cfg);

const stats = { games: 0, deaths: { headon: 0, body: 0, bite: 0 }, bites: 0, best: 0 };
let world;
let state = 'waiting'; // waiting | playing | paused | dead
let deadT = 0;
let fpsNow = 60;
const timing = { logic: 0, draw: 0 };

const ui = createUI(cfg, {
  onRestart: newWorld,
  onReplay: newWorld,
  getStats: () => ({
    ...stats,
    input: input.stats,
    fps: fpsNow,
    timing,
    snakes: world.snakes.length,
    food: world.foodAlive,
  }),
});

function newWorld() {
  world = createWorld(cfg, (Math.random() * 2 ** 31) | 0);
  R.reset(world);
  input.reset();
  state = 'waiting';
  ui.hideResult();
  stats.games++;
}
newWorld();

input.onFirstTouch = () => {
  if (state === 'waiting') {
    start(world);
    state = 'playing';
  } else if (state === 'paused') state = 'playing';
};

// Leaving the app pauses; the next touch resumes.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') {
    state = 'paused';
    input.reset();
  }
});

// Stop iPad Safari from scrolling, zooming or showing callouts.
// The settings panel is exempt so it can scroll and its sliders can be dragged.
for (const ev of ['touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
  document.addEventListener(
    ev,
    (e) => {
      if (ev === 'touchmove' && e.target.closest?.('#panel')) return;
      e.preventDefault();
    },
    { passive: false },
  );
}

let acc = 0;
const idle = { angle: null, boost: false };
R.app.ticker.add((ticker) => {
  const dt = Math.min(0.1, ticker.deltaMS / 1000);
  fpsNow += (1000 / Math.max(1, ticker.elapsedMS) - fpsNow) * 0.05;
  acc += dt;
  const W = R.app.screen.width;
  const H = R.app.screen.height;
  const t0 = performance.now();
  while (acc >= SIM_DT) {
    acc -= SIM_DT;
    if (state === 'playing' || state === 'dead') {
      const c = state === 'playing' ? input.control(R.headScreen(world), SIM_DT, W, H) : idle;
      step(world, SIM_DT, c);
      R.events(world);
      for (const e of world.events) {
        if (e.type === 'bite' && e.by.isPlayer) stats.bites++;
        if (e.type === 'death' && e.snake.isPlayer) {
          stats.deaths[e.cause]++;
          state = 'dead';
          deadT = 0;
        }
      }
      stats.best = Math.max(stats.best, world.player.L);
      if (state === 'dead') {
        deadT += SIM_DT;
        if (deadT >= 0.9 && deadT - SIM_DT < 0.9) ui.showResult(world.player.L);
      }
    }
  }
  const t1 = performance.now();
  R.draw(world, input, cfg, dt);
  const t2 = performance.now();
  timing.logic += (t1 - t0 - timing.logic) * 0.05;
  timing.draw += (t2 - t1 - timing.draw) * 0.05;
  ui.frame(world, 1000 / Math.max(1, ticker.elapsedMS));
});

// Test hook for automated checks (prototype only).
window.__proto = { get world() { return world; }, get state() { return state; }, cfg, input, timing };
