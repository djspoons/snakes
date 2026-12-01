// PROTOTYPE entry: a whole Game, Round after Round. Wires the shared headless game logic (the drag-steering
// prototype's sim.js, bots.js and Round table), touch input, the renderer and the screens.
// States: waiting (Arena live, Snake waits for a new touch) → playing ⇄ paused → cleared (celebration) →
// next Round; or dying / time out → the end screen (regular Round) or a short "0" (Special Round).

import { createRenderer } from './render.js';
import { createWorld, step, start, roundStatus, SIM_DT, GRACE } from '../../drag-steering/src/sim.js';
import { makeBrain, botControl } from '../../drag-steering/src/bots.js';
import { Input } from '../../drag-steering/src/input.js';
import { defaults } from '../../drag-steering/src/config.js';
import table from '../../drag-steering/src/rounds.json';
import { createGame, nextRound, finishRound, loadBest, saveBest } from './game.js';
import { createScreens } from './screens.js';
import { recordGame, setupLogPanel } from './log.js';

/* global __VERSION__ */
const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev';

// Grown-ups' URL switches (README): par=<factor> calibrates Par Time; fps=1 shows the frame rate.
// For testing only: round=<n> starts at Round n, bot=easy|medium|good lets a Par Bot play, fast=<k> runs k× time.
// Testing switches never save a Best Score.
const params = new URLSearchParams(location.search);
const num = (k, lo, hi, d) => {
  const v = Number(params.get(k));
  return params.has(k) && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
};
const calibration = num('par', 0.5, 4, 1);
const startRound = Math.floor(num('round', 1, 99, 1));
const botSkill = ['easy', 'medium', 'good'].includes(params.get('bot')) ? params.get('bot') : null;
const fast = num('fast', 1, 8, 1);
const showFps = params.get('fps') === '1';
const testing = startRound > 1 || !!botSkill || fast > 1;

const cfg = defaults(); // the settings the kids approved in Playtest round 1: absolute steering, 2-finger Boost, size decides
const R = await createRenderer(document.getElementById('game'));
const input = new Input(R.app.canvas, cfg);
const screens = createScreens({ version: VERSION, onPlayAgain: () => playAgain(), onPause: () => pause('button'), onResume: () => resume(), onRestart: () => restart() });
const logPanel = setupLogPanel({});

let game = null;
let cur = null;
let world = null;
let state = 'none'; // waiting | playing | paused | dying | frozen | over
let pausedFrom = null; // waiting | playing
let rec = null; // this Game in the playtest log
let roundRec = null;
let bestAtStart = null;
let newerVersion = false;

// Timers run on the game's clock, so they stop while the app is in the background.
const timers = [];
const after = (s, fn) => timers.push({ t: s, fn });

function newGame() {
  screens.hideEnd();
  game = createGame(table, { startRound, calibration });
  bestAtStart = loadBest(localStorage);
  rec = { id: `${Date.now()}-${(Math.random() * 1e6) | 0}`, at: Date.now(), version: VERSION, startRound, bot: botSkill, reached: startRound, score: 0, rounds: [] };
  beginRound();
}

function beginRound() {
  cur = nextRound(game);
  world = createWorld(cfg, (Math.random() * 2 ** 31) | 0, cur.r);
  if (botSkill) world.player.brain = makeBrain(world, botSkill, { par: true });
  R.reset(world, cur.kind);
  input.reset();
  screens.clearCenter();
  screens.setRound(cur);
  screens.updateStrip(world.player.L, cur.limit);
  screens.showIntro(cur);
  roundRec = { cause: null, bitten: 0, pauses: 0, turns: 0, frames: 0, frameT: 0, low: Infinity, secN: 0, secT: 0, work: 0 };
  rec.reached = cur.n;
  recordGame(rec);
  state = 'waiting';
  if (botSkill) after(0.8, startPlay);
}

function startPlay() {
  if (state !== 'waiting') return;
  start(world);
  state = 'playing';
  screens.hideIntro();
}

const elapsed = () => world.t - world.startT;
const timeLeft = () => (cur.limit ? cur.limit - (world.started ? elapsed() : 0) : null);

// Only a new touch starts a Round or resumes: input.reset() forgets fingers already on the glass.
// While paused, a touch anywhere on the Arena keeps playing (and starts a Round that was waiting).
input.onFirstTouch = () => {
  if (logPanel.isOpen()) return;
  if (state === 'paused') resume();
  if (state === 'waiting' && !botSkill) startPlay();
};

// why: 'button' (the ⏸ in the strip, also before the first touch), 'away' (left the app), 'turn' (iPad turned).
function pause(why) {
  if (why === 'turn' && roundRec) roundRec.turns++;
  if (state !== 'playing' && !(state === 'waiting' && why === 'button')) return;
  if (why !== 'turn') roundRec.pauses++;
  pausedFrom = state;
  state = 'paused';
  input.reset();
  screens.showPause();
}

function resume() {
  if (state !== 'paused') return;
  state = pausedFrom;
  input.reset();
  screens.hidePause();
  if (state === 'waiting') after(0.3, () => state === 'waiting' && screens.showIntro(cur));
}

// Start over from the pause screen: the Round so far goes in the log as left unfinished, then a new Game.
function restart() {
  if (state !== 'paused') return;
  state = 'frozen';
  finishRound(game, 'quit', world.started ? elapsed() : 0, world.player.L, roundExtra());
  logRound();
  timers.length = 0;
  screens.fade(true);
  after(0.32, () => {
    newGame();
    screens.fade(false);
  });
}
// Leaving the app, and turning the iPad, pause the Round.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause('away');
});
matchMedia('(orientation: portrait)').addEventListener('change', () => pause('turn'));

function roundExtra() {
  const r = roundRec;
  return {
    cause: r.cause,
    bitten: r.bitten,
    pauses: r.pauses,
    turns: r.turns,
    fps: r.frameT > 0 ? Math.round(r.frames / r.frameT) : null,
    fpsLow: Number.isFinite(r.low) ? Math.round(r.low) : null,
    workMs: r.frames ? Math.round((r.work / r.frames) * 10) / 10 : null,
  };
}

function logRound() {
  rec.rounds.push(game.history[game.history.length - 1]);
  rec.score = game.score;
  recordGame(rec);
}

function clearRound() {
  state = 'frozen';
  screens.updateStrip(world.player.L, timeLeft());
  const before = game.score;
  const points = finishRound(game, 'cleared', elapsed(), world.player.L, roundExtra());
  logRound();
  // The Best Score is saved at every clear the running total beats it (with the Round the Game has reached).
  if (!testing) saveBest(localStorage, game.score, cur.n + 1);
  R.sparkle(world);
  const secs = screens.celebrate({ c: cur, time: elapsed(), points, before, after: game.score });
  after(secs, nextRoundFade);
}

function nextRoundFade() {
  screens.fade(true);
  after(0.32, () => {
    beginRound();
    screens.fade(false);
  });
}

function failRound(outcome) {
  state = 'frozen';
  screens.updateStrip(world.player.L, timeLeft());
  const L = world.player.L;
  finishRound(game, outcome, elapsed(), L, roundExtra());
  logRound();
  if (cur.special) {
    // It can't end the Game: a short "0", then the next Round.
    after(screens.specialFail(cur, outcome), nextRoundFade);
  } else after(outcome === 'timeout' ? 0.9 : 0, () => endGame(outcome, L));
}

function endGame(outcome, L) {
  state = 'over';
  if (!testing) saveBest(localStorage, game.score, cur.n);
  const best = loadBest(localStorage);
  const newBest = !testing && game.score > 0 && game.score > bestAtStart.score;
  rec.newBest = newBest;
  recordGame(rec);
  screens.showEnd({
    round: cur.n,
    start: cur.r.startLength,
    goal: cur.r.goalLength,
    length: L,
    timeout: outcome === 'timeout',
    score: game.score,
    best,
    oldBest: bestAtStart,
    newBest,
  });
  checkLatest();
}

// Versions (djspoons/snakes issue 18, the prototype half): the launcher one folder up opens the version named
// in latest.json. When a newer one has been published, the corner shows a marker and Play again switches to it.
async function checkLatest() {
  if (typeof VERSION !== 'number') return;
  try {
    const res = await fetch('../latest.json', { cache: 'no-store' });
    const { version } = await res.json();
    newerVersion = Number(version) > VERSION;
    document.getElementById('version').textContent = `v${VERSION}${newerVersion ? ' •' : ''}`;
  } catch {}
}
function playAgain() {
  if (newerVersion) location.replace('../' + location.search);
  else newGame();
}

// Stop iPad Safari from scrolling, zooming or showing callouts (the grown-ups' log can still scroll).
for (const ev of ['touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
  document.addEventListener(
    ev,
    (e) => {
      if (ev === 'touchmove' && e.target.closest?.('#log')) return;
      e.preventDefault();
    },
    { passive: false },
  );
}

const idle = { angle: null, boost: false };
function tick() {
  const W = R.app.screen.width;
  const H = R.app.screen.height;
  let ctl = idle;
  if (state === 'playing') {
    ctl = botSkill ? botControl(world, world.player, SIM_DT, elapsed() < GRACE) : input.control(R.headScreen(world), SIM_DT, W, H);
  }
  step(world, SIM_DT, ctl);
  R.events(world);
  for (const e of world.events) {
    if (e.type === 'bite' && e.snake.isPlayer) roundRec.bitten++;
    if (e.type === 'death' && e.snake.isPlayer) roundRec.cause = { bite: 'Bitten', headon: 'Head-on', body: 'hit a body' }[e.cause];
  }
  if (state !== 'playing') return;
  const st = roundStatus(world);
  if (st === 'died') {
    // The Snake turns into Remains and the camera holds on the Arena.
    state = 'dying';
    after(1.5, () => failRound('died'));
  } else if (st === 'cleared') clearRound();
  else if (cur.limit && elapsed() >= cur.limit) failRound('timeout');
}

let acc = 0;
let fpsShown = 0;
const timing = { logic: 0, draw: 0 };
R.app.ticker.add((ticker) => {
  const dt = Math.min(0.1, ticker.deltaMS / 1000);
  for (let i = timers.length - 1; i >= 0; i--) {
    timers[i].t -= dt;
    if (timers[i].t <= 0) {
      const fn = timers[i].fn;
      timers.splice(i, 1);
      fn();
    }
  }
  const t0 = performance.now();
  if (state === 'playing' || state === 'dying') {
    acc += dt * fast;
    while (acc >= SIM_DT) {
      acc -= SIM_DT;
      tick();
      if (state !== 'playing' && state !== 'dying') {
        acc = 0;
        break;
      }
    }
  } else acc = 0;
  const t1 = performance.now();
  R.draw(world, input, cfg, dt, { ring: state === 'waiting' || state === 'paused', hands: state === 'playing' });
  if (state === 'waiting' || state === 'playing' || state === 'paused') screens.updateStrip(world.player.L, timeLeft());
  screens.setPauseButton(state === 'waiting' || state === 'playing');
  const t2 = performance.now();
  timing.logic += (t1 - t0 - timing.logic) * 0.05;
  timing.draw += (t2 - t1 - timing.draw) * 0.05;
  // Frame rate while playing, for the playtest log: the average and the slowest whole second.
  if (state === 'playing') {
    const r = roundRec;
    const real = ticker.deltaMS / 1000;
    r.frames++;
    r.frameT += real;
    r.work += t2 - t0;
    r.secN++;
    r.secT += real;
    if (r.secT >= 1) {
      r.low = Math.min(r.low, r.secN / r.secT);
      r.secN = r.secT = 0;
    }
  }
  if (showFps && (fpsShown += dt) > 0.5) {
    fpsShown = 0;
    screens.setFps(`${Math.round(ticker.FPS)} fps · logic ${timing.logic.toFixed(1)} + drawing ${timing.draw.toFixed(1)} ms`);
  }
});

newGame();

// Test hook for automated checks (prototype only).
window.__game = {
  get state() { return state; },
  get world() { return world; },
  get game() { return game; },
  get cur() { return cur; },
  timing,
  // Shows the end screen with made-up numbers, to check its layout and the new-Best animation.
  testEnd(newBest = true) {
    state = 'over';
    screens.showEnd({ round: 9, start: 35, goal: 250, length: 170, timeout: false, score: 1240, best: { score: 1240, round: 9 }, oldBest: { score: newBest ? 830 : 1240, round: 7 }, newBest });
  },
};
