// PROTOTYPE smoke check: run the game logic headless from a seed (no renderer) and report what happened.
import { createWorld, step, start, SIM_DT } from '../src/sim.js';
import { defaults } from '../src/config.js';

for (const [name, over] of [['hitter dies', { rule: 'hitter' }], ['size decides (default)', {}], ['worst case', { worst: true }]]) {
  const cfg = { ...defaults(), ...over };
  const w = createWorld(cfg, 42);
  start(w);
  let deaths = 0, bites = 0, bounces = 0, eats = 0, playerDeathT = null;
  const t0 = performance.now();
  const seconds = 120;
  for (let k = 0; k < seconds * 60; k++) {
    // Player: steer in a slow circle, Boost now and then.
    const ctl = { angle: w.player.alive ? w.player.angle + 0.02 : null, boost: k % 600 < 60 };
    step(w, SIM_DT, ctl);
    for (const e of w.events) {
      if (e.type === 'death') { deaths++; if (e.snake.isPlayer && playerDeathT == null) playerDeathT = w.t.toFixed(1); }
      if (e.type === 'bite') bites++;
      if (e.type === 'bounce') bounces++;
      if (e.type === 'eat') eats++;
    }
  }
  const ms = performance.now() - t0;
  const lens = w.snakes.filter((s) => !s.isPlayer).map((s) => Math.round(s.L));
  console.log(`${name}: ${seconds}s sim in ${ms.toFixed(0)} ms (${(ms / (seconds * 60)).toFixed(2)} ms/step); R=${w.R}; deaths=${deaths} bites=${bites} bounces=${bounces} eats=${eats}; player died at ${playerDeathT ?? 'never'} L=${w.player.L.toFixed(1)}; food=${w.foodAlive}/${w.foodTarget}; bots=${lens.length} lengths ${lens.sort((a, b) => b - a).join(',')}`);
}
