// PROTOTYPE check: whole Games played headless by a Par Bot through the same Game model the page uses
// (src/game.js), from seeds. Catches loop mistakes (scoring, Special Rounds not ending the Game, time outs)
// and shows how far a Par Bot of each skill gets.
//   npm run game-check                       # 3 Games each for Easy, Medium and Good
//   npm run game-check -- --games 10 --skills good
import { readFileSync } from 'node:fs';
import { createWorld, step, start, roundStatus, SIM_DT, GRACE } from '../../drag-steering/src/sim.js';
import { makeBrain, botControl } from '../../drag-steering/src/bots.js';
import { defaults } from '../../drag-steering/src/config.js';
import { createGame, nextRound, finishRound, CLEAR_POINTS, SPEED_POINTS } from '../src/game.js';

const table = JSON.parse(readFileSync(new URL('../../drag-steering/src/rounds.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const opt = { games: 3, skills: ['easy', 'medium', 'good'], maxRound: 24 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--games') opt.games = Number(args[++i]);
  if (args[i] === '--skills') opt.skills = args[++i].split(',');
}

function playRound(cur, skill, seed) {
  const w = createWorld(defaults(), seed, cur.r);
  w.player.brain = makeBrain(w, skill, { par: true });
  start(w);
  const cap = cur.limit ?? cur.r.aimSeconds * 5;
  while (true) {
    step(w, SIM_DT, botControl(w, w.player, SIM_DT, w.t - w.startT < GRACE));
    const st = roundStatus(w);
    const t = w.t - w.startT;
    if (st !== 'playing') return { outcome: st, time: t, L: w.player.L };
    if (t >= cap) return { outcome: 'timeout', time: t, L: w.player.L };
  }
}

let problems = 0;
const check = (ok, msg) => {
  if (!ok) {
    problems++;
    console.log('  PROBLEM: ' + msg);
  }
};

for (const skill of opt.skills) {
  console.log(`${skill} Par Bot:`);
  for (let gi = 0; gi < opt.games; gi++) {
    const g = createGame(table);
    const line = [];
    let expected = 0;
    while (!g.over && g.round < opt.maxRound) {
      const cur = nextRound(g);
      const res = playRound(cur, skill, 1000 * gi + cur.n);
      const before = g.score;
      const pts = finishRound(g, res.outcome, res.time, res.L);
      if (res.outcome === 'cleared') {
        expected += pts.clear + pts.speed;
        check(pts.clear === CLEAR_POINTS && pts.speed >= 0 && pts.speed <= SPEED_POINTS, `Round ${cur.n}: points ${JSON.stringify(pts)}`);
        check(res.time < cur.par || pts.speed === 0, `Round ${cur.n}: a speed bonus after Par Time`);
      } else {
        check(g.score === before, `Round ${cur.n}: a failed Round changed the Score`);
        check(g.over === !cur.special, `Round ${cur.n}: failing a ${cur.kind} Round ${g.over ? 'ended' : 'did not end'} the Game`);
      }
      line.push(`${cur.n}${cur.special ? cur.kind[0].toUpperCase() : ''}:${res.outcome === 'cleared' ? Math.round(res.time) + 's' : res.outcome === 'died' ? '✗' : '⏱'}`);
    }
    check(g.score === expected, `Score ${g.score} is not the sum of the clears (${expected})`);
    console.log(`  Game ${gi + 1}: reached Round ${g.round}, Score ${g.score}  [${line.join(' ')}]`);
  }
}
console.log(problems ? `${problems} problem(s)` : 'No problems found.');
process.exit(problems ? 1 : 0);
