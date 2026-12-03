// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Round simulation (spec section 13). Simulated Players at Easy, Medium and Good play every Round many times
// from fixed seeds, in parallel worker threads. Writes Target Time into docs/spec/rounds.json and a Markdown
// report into research/reports/. Same seeds, same results. Run it after any change to rules, Bots or the table.
//
//   npm run round-sim                       # 100 runs per Round and skill, Rounds 1-16
//   npm run round-sim -- --runs 20          # quick check
//   options: --runs N  --rounds 1-16  --workers N (default: one per core)  --no-write (leave rounds.json and the report alone)
//   The number of workers doesn't change the results.
//
// It also scores every run with the Score decided on #27, before the game takes it up, so the report shows
// average points per Round for tuning. Tune with these options (defaults in PROPOSED below):
//   --calibration 1.25  --per-second 10  --bell swarm=55,feast=25,giant=52  --special-mult 1,1

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { roundSettings, runRound, targetTimeFor, TARGET_TIME_CALIBRATION, SPECIAL_EVERY } from '../src/logic/rounds.js';
import { roundPoints } from '../src/logic/game.js';
import { BOT_LIMIT_FRAC, HIT_SCALE } from '../src/logic/rules.js';

const SKILLS = ['easy', 'medium', 'good'];
const CAP_FACTOR = 5; // safety cap on simulated time: 5× the Round's aimed clear time, counts as not cleared
// The Score decided on #27, measured here before the game takes it up. A Round earns the Length gained
// (final Length − Start Length, never below 0), plus perSecond × the whole seconds a regular clear beats a
// Target Time of the Good Simulated Player's median × calibration. Time limits stay what they are now, in
// seconds. A Special Round runs to its bell (seconds, per kind) with no Goal; a death keeps what was grown.
// Its Length gained is multiplied by specialMult.base + specialMult.step × which Special it is (Round n ÷
// SPECIAL_EVERY): ×2, ×3, ×4 … so Specials keep up with the regular Rounds around them.
const PROPOSED = { calibration: 1.25, perSecond: 10, bell: { swarm: 55, feast: 25, giant: 52 }, specialMult: { base: 1, step: 1 } };
const specialMultiplier = (n, opt) => opt.specialMult.base + opt.specialMult.step * (n / SPECIAL_EVERY);
const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(here, '..');
const TABLE = path.join(REPO, 'docs/spec/rounds.json');

// The world seed for run i of Round n. Every skill plays the same seeds, so they face the same starts.
const seedFor = (n, i) => (Math.imul(n, 100003) + Math.imul(i + 1, 7919) + 12345) >>> 0;

if (!isMainThread) {
  parentPort.on('message', (task) => {
    if (task === 'done') process.exit(0);
    const r = runRound(task.round, task.skill, task.seed, task.cap, { bell: task.bell });
    parentPort.postMessage({ key: task.key, ...r });
  });
} else {
  main();
}

function parseArgs() {
  const a = process.argv.slice(2);
  const opt = {
    runs: 100, rounds: [1, 16], workers: availableParallelism(), write: true,
    calibration: PROPOSED.calibration, perSecond: PROPOSED.perSecond, bell: { ...PROPOSED.bell }, specialMult: { ...PROPOSED.specialMult },
  };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--runs') opt.runs = Number(a[++i]);
    else if (a[i] === '--rounds') opt.rounds = a[++i].split('-').map(Number);
    else if (a[i] === '--workers') opt.workers = Number(a[++i]);
    else if (a[i] === '--no-write') opt.write = false;
    else if (a[i] === '--calibration') opt.calibration = Number(a[++i]);
    else if (a[i] === '--per-second') opt.perSecond = Number(a[++i]);
    else if (a[i] === '--special-mult') {
      const [base, step] = a[++i].split(',').map(Number);
      opt.specialMult = { base, step };
    }
    else if (a[i] === '--bell') {
      for (const kv of a[++i].split(',')) {
        const [kind, secs] = kv.split('=');
        if (!(kind in opt.bell)) throw new Error(`--bell: unknown Special kind ${kind}`);
        opt.bell[kind] = Number(secs);
      }
    }
  }
  if (opt.rounds.length === 1) opt.rounds.push(opt.rounds[0]);
  return opt;
}

async function main() {
  const opt = parseArgs();
  const commit = gitCommit();
  const table = JSON.parse(readFileSync(TABLE, 'utf8'));
  const rounds = [];
  for (let n = opt.rounds[0]; n <= opt.rounds[1]; n++) rounds.push(roundSettings(table, n));

  // Longest Rounds first so the workers finish together.
  const tasks = [];
  for (const r of rounds) {
    for (const skill of SKILLS) {
      for (let i = 0; i < opt.runs; i++) {
        // A Special Round also plays on to its bell, for the proposed Score (#27), in the same run: the Goal
        // still gives its Target Time.
        const bell = r.kind === 'regular' ? null : opt.bell[r.kind];
        tasks.push({ key: `${r.round}|${skill}|${i}`, round: r, skill, seed: seedFor(r.round, i), cap: CAP_FACTOR * r.aimSeconds, bell });
      }
    }
  }
  const weight = (t) => Math.max(t.cap, t.bell ?? 0) * (t.round.bots.length + 1);
  tasks.sort((x, y) => weight(y) - weight(x));

  console.log(`Round simulation: Rounds ${opt.rounds[0]}-${opt.rounds[1]}, ${opt.runs} runs per Round and skill, ${opt.workers} workers, ${tasks.length} runs`);
  const t0 = Date.now();
  const results = new Map();
  await new Promise((resolve, reject) => {
    let next = 0;
    let done = 0;
    let lastLog = 0;
    for (let k = 0; k < opt.workers; k++) {
      const wk = new Worker(fileURLToPath(import.meta.url));
      wk.on('error', reject);
      const feed = () => wk.postMessage(next < tasks.length ? tasks[next++] : 'done');
      wk.on('message', ({ bell, ...m }) => {
        results.set(m.key, m);
        if (bell) results.set(`${m.key}|bell`, bell);
        done++;
        if (Date.now() - lastLog > 30000 || done === tasks.length) {
          lastLog = Date.now();
          console.log(`  ${done}/${tasks.length} runs, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
        }
        if (done === tasks.length) resolve();
        feed();
      });
      feed();
    }
  });
  const wallMin = (Date.now() - t0) / 60000;

  const rows = rounds.map((r) => summarise(r, opt, results));
  for (const row of rows) printRow(row);
  printScores(rows, opt);

  if (opt.write) {
    for (const row of rows) {
      const t = table.rounds.find((x) => x.round === row.round.round);
      const target = row.targetTime == null ? null : Math.round(row.targetTime * 10) / 10;
      if (t) t.targetTime = target;
      else (table.formulaTargetTimes ??= {})[row.round.round] = target;
    }
    writeFileSync(TABLE, formatTable(table));
    const date = new Date().toISOString().slice(0, 10);
    // A second run on the same day gets -2, -3… so earlier reports are kept.
    let out = path.join(REPO, 'research/reports', `round-sim-${date}.md`);
    for (let n = 2; existsSync(out); n++) out = path.join(REPO, 'research/reports', `round-sim-${date}-${n}.md`);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, report(rows, opt, wallMin, commit));
    console.log(`Wrote Target Times to ${path.relative(REPO, TABLE)} and the report to ${path.relative(REPO, out)}`);
  }
  console.log(`Done in ${wallMin.toFixed(1)} min`);
}

const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const p = (s.length - 1) * q;
  const lo = Math.floor(p);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (p - lo);
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function summarise(round, opt, results) {
  const runs = opt.runs;
  const get = (skill, suffix = '') => Array.from({ length: runs }, (_, i) => results.get(`${round.round}|${skill}|${i}${suffix}`));
  // Target Time from the Good Simulated Player's clears (the run is the same with or without a time limit).
  const good = get('good');
  const goodClears = good.filter((r) => r.outcome === 'cleared').map((r) => r.time);
  const medianGood = quantile(goodClears, 0.5);
  const targetTime = medianGood == null ? null : medianGood * TARGET_TIME_CALIBRATION;
  // The Target Time and time limit play will read once this run is written (rounded to 0.1 s, then
  // targetTimeFor, as nextRound does). Clear rates and both Scores judge time-outs against this limit.
  const playTarget = targetTime == null ? null : targetTimeFor(null, { ...round, targetTime: Math.round(targetTime * 10) / 10 });
  const limit = round.timeLimitFactor && playTarget ? round.timeLimitFactor * playTarget : null;
  const bySkill = {};
  for (const skill of SKILLS) {
    const rs = get(skill);
    const fails = { headon: 0, body: 0, bite: 0, timeout: 0, cap: 0 };
    const times = [];
    for (const r of rs) {
      if (limit != null && r.time > limit) fails.timeout++;
      else if (r.outcome === 'cleared') times.push(r.time);
      else if (r.outcome === 'died') fails[r.cause]++;
      else fails.cap++;
    }
    bySkill[skill] = {
      score: scoreRuns(round, rs, limit, medianGood, opt, get(skill, '|bell')),
      oldScore: oldScoreRuns(rs, limit, playTarget),
      clearRate: times.length / runs,
      p25: quantile(times, 0.25),
      median: quantile(times, 0.5),
      p75: quantile(times, 0.75),
      fails,
      bounces: mean(rs.map((r) => r.bounces)),
      bitten: mean(rs.map((r) => r.bitten)),
    };
  }
  const all = SKILLS.flatMap((s) => get(s));
  return {
    round,
    targetTime,
    limit,
    goodClearsNoLimit: goodClears.length / runs,
    bySkill,
    // Bot Lengths when the Good Simulated Player's run ended (about Target Time into the Round).
    drift: {
      startLongest: Math.max(...round.bots.map((g) => g.length[1])),
      longestMedian: quantile(good.map((r) => r.botLongest), 0.5),
      longestMax: Math.max(...good.map((r) => r.botLongest)),
      medianBot: quantile(good.map((r) => r.botMedian), 0.5),
    },
    // The Bot Length limit's target (spec 4.9), over every Simulated Player's clears: no Bot longer than the Goal, and how often
    // some Bot is still longer than the Player when the Player reaches the Goal.
    atClear: (() => {
      const c = all.filter((r) => r.outcome === 'cleared');
      return {
        clears: c.length,
        overGoal: c.filter((r) => r.botLongest > round.goalLength).length,
        overPlayer: c.filter((r) => r.botsLongerThanPlayer > 0).length,
      };
    })(),
    fails: SKILLS.reduce((acc, s) => {
      for (const [k, v] of Object.entries(bySkill[s].fails)) acc[k] = (acc[k] ?? 0) + v;
      return acc;
    }, {}),
    bouncesPerRun: mean(all.map((r) => r.bounces)),
    bittenPerRun: mean(all.map((r) => r.bitten)),
  };
}

// The proposed Score (#27) for one skill's runs. A regular Round averages over its clears (within the time
// limit) only. A Special Round averages over every run to the bell, a death keeping what was grown.
// perAttempt: the average over every run, a run that scores nothing counting as 0.
function scoreRuns(round, rs, limit, medianGood, opt, bellRuns) {
  const gained = (r) => Math.max(0, r.playerL - round.startLength);
  if (round.kind !== 'regular') {
    const g = bellRuns.map(gained);
    const mult = specialMultiplier(round.round, opt);
    const m = mean(g) * mult;
    return { runs: g.length, mean: m, perAttempt: m, gained: mean(g), mult, speed: 0, survived: bellRuns.filter((r) => r.outcome === 'bell').length / bellRuns.length };
  }
  const target = medianGood == null ? null : medianGood * opt.calibration;
  const clears = rs.filter((r) => r.outcome === 'cleared' && (limit == null || r.time <= limit));
  const speed = (r) => (target == null ? 0 : opt.perSecond * Math.floor(Math.max(0, target - r.time)));
  const g = clears.map(gained);
  const sp = clears.map(speed);
  // With no clears, the averages over clears are unknown (null), not 0; per attempt they are 0.
  if (!clears.length) return { runs: 0, mean: null, perAttempt: 0, gained: null, speed: null, target, fastShare: 0 };
  return { runs: clears.length, mean: mean(g) + mean(sp), perAttempt: ((mean(g) + mean(sp)) * clears.length) / rs.length, gained: mean(g), speed: mean(sp), target, fastShare: clears.length && target != null ? clears.filter((r) => r.time < target).length / clears.length : 0 };
}

// The game's Score today (spec 7), for comparison, through the game's own code: roundPoints against the
// Target Time play would read once this run is written (targetTimeFor). Every Round, Specials included,
// stops at the Goal: a clear within the time limit scores, a death or a time-out scores 0.
function oldScoreRuns(rs, limit, target) {
  if (target == null) return { runs: 0, mean: null, perAttempt: null };
  const pts = rs.filter((r) => r.outcome === 'cleared' && (limit == null || r.time <= limit)).map((r) => roundPoints(r.time, target).total);
  return { runs: pts.length, mean: pts.length ? mean(pts) : null, perAttempt: mean(pts) * (pts.length / rs.length) };
}

// For each Round, its Medium average × what it's compared with: a regular Round with the regular Round
// before it (the ramp skips the Specials), a Special Round with the Round just before it.
// which: 'score' (the Score decided on #27) or 'oldScore' (the game's today).
const SCORE_SKILL = 'medium';
function scoreRatios(rows, which = 'score') {
  return rows.map((row, k) => {
    const before = row.round.kind === 'regular' ? rows.slice(0, k).reverse().find((r) => r.round.kind === 'regular') : rows[k - 1];
    const a = before?.bySkill[SCORE_SKILL][which].mean;
    const b = row.bySkill[SCORE_SKILL][which].mean;
    return a && b != null ? b / a : null;
  });
}

// Each Round's share of the whole Game: its Medium average over clears ÷ the sum of them over every Round run.
function scoreShares(rows, which) {
  const total = rows.reduce((a, row) => a + (row.bySkill[SCORE_SKILL][which].mean ?? 0), 0);
  return rows.map((row) => (total ? (row.bySkill[SCORE_SKILL][which].mean ?? 0) / total : null));
}

function printScores(rows, opt) {
  const ratios = scoreRatios(rows);
  const oldRatios = scoreRatios(rows, 'oldScore');
  let total = 0;
  console.log(`Proposed Score (#27): calibration ${opt.calibration}, ${opt.perSecond} points per second, bells ${JSON.stringify(opt.bell)}, Special multiplier ${opt.specialMult.base} + ${opt.specialMult.step} × (n ÷ ${SPECIAL_EVERY})`);
  rows.forEach((row, k) => {
    const s = row.bySkill[SCORE_SKILL].score;
    total += s.mean ?? 0;
    console.log(
      `  Round ${row.round.round} (${row.round.kind}): average E/M/G ${SKILLS.map((x) => f0(row.bySkill[x].score.mean)).join('/')}` +
        (s.mult ? ` | Medium ${f0(s.gained)} grown × ${s.mult}` : ` | Medium ${f0(s.gained)} grown + ${f0(s.speed)} speed`) + (ratios[k] ? `, ×${ratios[k].toFixed(2)}` : '') + `, Game so far ${f0(total)}` +
        ` | today's Score ${f0(row.bySkill[SCORE_SKILL].oldScore.mean)}` + (oldRatios[k] ? ` ×${oldRatios[k].toFixed(2)}` : ''),
    );
  });
}

const f0 = (x) => (x == null ? '–' : Math.round(x).toString());
const pct = (x) => `${Math.round(x * 100)}%`;
const kindLabel = (k) => (k === 'regular' ? 'regular' : `Special: ${k[0].toUpperCase()}${k.slice(1)}`);
const mixLabel = (bots) =>
  bots.map((g) => `${g.count} ${g.skill[0].toUpperCase()}${g.skill.slice(1)} ${g.length[0]}–${g.length[1]}`).join(', ');

function printRow(row) {
  const s = row.bySkill;
  console.log(
    `Round ${row.round.round} (${row.round.kind}): Target ${f0(row.targetTime)} s` +
      (row.limit ? `, limit ${f0(row.limit)} s` : '') +
      ` | clear E/M/G ${SKILLS.map((k) => pct(s[k].clearRate)).join('/')}` +
      ` | median clear E/M/G ${SKILLS.map((k) => f0(s[k].median)).join('/')} s` +
      ` | Bots at end: longest ${f0(row.drift.longestMedian)} (max ${f0(row.drift.longestMax)}), median ${f0(row.drift.medianBot)}` +
      ` | fails ${JSON.stringify(row.fails)} | Player bounces/run ${row.bouncesPerRun.toFixed(1)}, Bitten/run ${row.bittenPerRun.toFixed(1)}`,
  );
}

// The commit the logic came from, taken before this run writes anything.
function gitCommit() {
  try {
    let c = execSync('git rev-parse --short HEAD', { cwd: REPO }).toString().trim();
    if (execSync('git status --porcelain src/logic scripts docs/spec/rounds.json', { cwd: REPO }).toString().trim()) c += ' plus uncommitted changes';
    return c;
  } catch {
    return 'unknown';
  }
}

function report(rows, opt, wallMin, commit) {
  const L = [];
  L.push(`# Round simulation report, ${new Date().toISOString().slice(0, 10)}`);
  L.push('');
  L.push(
    `Simulated Players at Easy, Medium and Good played Rounds ${opt.rounds[0]}–${opt.rounds[1]} of the v1 Round table ([\`docs/spec/rounds.json\`](../../docs/spec/rounds.json); Rounds beyond 10 come from the formula in spec section 6.3), with the game's logic in [\`src/logic/\`](../../src/logic/).`,
  );
  L.push('');
  L.push(`- **Runs:** ${opt.runs} per Round and Simulated Player skill (${opt.runs * 3 * rows.length} in all), ${opt.workers} worker threads, ${wallMin.toFixed(1)} min wall time.`);
  L.push(`- **Seeds:** run *i* of Round *n* uses world seed \`(n·100003 + (i+1)·7919 + 12345) mod 2³²\`; all three skills play the same seeds. Rerunning gives the same numbers.`);
  L.push(`- **Rules:** v1's rules (spec section 4): size decides with a ${Math.round((1 - HIT_SCALE) * 100)}% collision margin (a longer hitter Bites; a hitter that is shorter or exactly as long **bounces off**), Head-on won by the longer Snake, the Boost budget, v1's speeds and turn rates.`);
  L.push(`- **Target Time** = median clear time of the Good Simulated Player × calibration factor **${TARGET_TIME_CALIBRATION.toFixed(1)}**. The factor stays 1.0 until playtests calibrate it. Time limits are the Round's multiple of Target Time.`);
  L.push(`- **Safety cap:** a run stops after ${CAP_FACTOR}× the Round's aimed clear time and counts as not cleared.`);
  L.push(`- **Commit:** \`${commit}\`.`);
  L.push(`- The Round table is a **first draft to tune**; these numbers are for reading the shape of the ramp, not final values.`);
  L.push('');
  L.push('| Round | Kind | Start → Goal | Bot mix (count, skill, Length) | Food | Time limit | Target Time | Clear rate E / M / G | Clear time, median (p25–p75): Easy | Medium | Good | Bots at end: longest (max) / median | At clear: a Bot over the Goal / a Bot longer than the Player | Failures: Head-on / Bitten / time out / cap | Per run: Player bounces / times Bitten |');
  L.push('|' + '---|'.repeat(15));
  for (const row of rows) {
    const r = row.round;
    const s = row.bySkill;
    const t = (k) => (s[k].median == null ? '–' : `${f0(s[k].median)} (${f0(s[k].p25)}–${f0(s[k].p75)})`);
    const fl = row.fails;
    const headon = fl.headon + fl.body; // body deaths only happen under "hitter dies"
    L.push(
      `| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${r.startLength} → ${r.goalLength} | ${mixLabel(r.bots)} | ${r.food}× | ${r.timeLimitFactor ? `${r.timeLimitFactor}× Target = ${f0(row.limit)} s` : 'none'} | ${f0(row.targetTime)} s | ${SKILLS.map((k) => pct(s[k].clearRate)).join(' / ')} | ${t('easy')} | ${t('medium')} | ${t('good')} | ${f0(row.drift.longestMedian)} (${f0(row.drift.longestMax)}) / ${f0(row.drift.medianBot)} | ${pct(row.atClear.overGoal / (row.atClear.clears || 1))} / ${pct(row.atClear.overPlayer / (row.atClear.clears || 1))} | ${headon} / ${fl.bite} / ${fl.timeout} / ${fl.cap} | ${row.bouncesPerRun.toFixed(1)} / ${row.bittenPerRun.toFixed(1)} |`,
    );
  }
  L.push('');
  L.push('\\* from the formula, not the table. Times are in seconds. Clear rates count a clear after the time limit as a time out. "Bots at end" is the Bot Lengths when the Good Simulated Player\'s run ended (about Target Time in), median over runs, with the largest seen in brackets; compare with the Round\'s Start and Goal and with the mix. Bots grow toward a Length limit of ' + BOT_LIMIT_FRAC * 100 + '% of the Goal Length with diminishing returns. "At clear" is over every Simulated Player\'s clears: the share with a Bot longer than the Goal Length (the target is none) and the share with a Bot still longer than the Player. Failures are summed over all three skills; "Bitten" means Bitten down to nothing. Bounces and times Bitten (any Bite, fatal or not) are per run, averaged over all three skills.');
  L.push('');
  L.push(...scoreSection(rows, opt));
  L.push('## What stands out');
  L.push('');
  for (const line of standouts(rows)) L.push(`- ${line}`);
  L.push('');
  return L.join('\n');
}

// The proposed Score (#27), Round by Round.
function scoreSection(rows, opt) {
  const L = [];
  const ratios = scoreRatios(rows);
  const bells = Object.entries(opt.bell).map(([k, v]) => `${k[0].toUpperCase()}${k.slice(1)} ${v} s`).join(', ');
  L.push('## Points per Round: the Score decided on #27');
  L.push('');
  L.push(`Not yet in the game. Each run is scored as [#27](https://github.com/djspoons/snakes/issues/27) decided:`);
  L.push('');
  L.push(`- **A regular Round** earns the Length gained (final Length − Start Length) plus a speed bonus of ${opt.perSecond} × the whole seconds under a Target Time of the Good Simulated Player's median clear time × **${opt.calibration}**. Time limits stay as above, in seconds. The average is over clears within the time limit only.`);
  L.push(`- **A Special Round** runs to its bell with no Goal: ${bells}. It earns the Length gained × a multiplier of ${opt.specialMult.base} + ${opt.specialMult.step} × which Special it is (Round n ÷ ${SPECIAL_EVERY}), and a death before the bell keeps what was grown. The average is over every run.`);
  L.push(`- **×** compares the Medium average with the regular Round before it, for a regular Round (the ramp skips the Specials), and with the Round just before it, for a Special Round. **Game so far** adds up the Medium averages from Round ${rows[0].round.round}.`);
  L.push('');
  L.push('| Round | Kind | Target Time (proposed) or bell | Average points E / M / G | Medium: grown + speed, or grown × multiplier | Medium: clears / runs scored, and beat Target Time (or reached the bell) | × | Game so far |');
  L.push('|' + '---|'.repeat(8));
  let total = 0;
  rows.forEach((row, k) => {
    const r = row.round;
    const s = row.bySkill[SCORE_SKILL].score;
    total += s.mean ?? 0;
    const special = r.kind !== 'regular';
    L.push(
      `| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${special ? `bell ${opt.bell[r.kind]} s` : `${f0(s.target)} s`} | ${SKILLS.map((x) => f0(row.bySkill[x].score.mean)).join(' / ')} | ${special ? `${f0(s.gained)} × ${s.mult}` : `${f0(s.gained)} + ${f0(s.speed)}`} | ${s.runs}, ${pct(special ? s.survived : s.fastShare)} | ${ratios[k] ? `×${ratios[k].toFixed(2)}` : '–'} | ${f0(total)} |`,
    );
  });
  L.push('');
  L.push(...comparisonSection(rows));
  return L;
}

// The Score decided on #27 against the game's Score today, from the same runs (the seeds are fixed), so the
// difference is the scoring alone.
function comparisonSection(rows) {
  const L = [];
  const pick = (row, which) => row.bySkill[SCORE_SKILL][which];
  const ratio = { old: scoreRatios(rows, 'oldScore'), now: scoreRatios(rows, 'score') };
  const share = { old: scoreShares(rows, 'oldScore'), now: scoreShares(rows, 'score') };
  const x = (r) => (r == null ? '–' : `×${r.toFixed(2)}`);
  const sh = (v) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
  L.push('## The game\'s Score today against the Score decided on #27');
  L.push('');
  L.push(`The same runs, scored both ways, for the Medium Simulated Player. The seeds are fixed, so only the scoring differs.`);
  L.push('');
  L.push(`- **Today's Score** (spec 7), worked out with the game's own \`roundPoints\` and \`targetTimeFor\`: a clear earns 100 plus a speed bonus of up to 50 that shrinks to 0 at Target Time. Every Round stops at its Goal, Special Rounds included. A death or a time-out earns 0.`);
  L.push(`- **The decided Score:** as in the table above.`);
  L.push(`- **Over clears** averages the runs that score, as the table above does. **Per attempt** averages every run, one that scores nothing counting as 0. In a Special Round today a death or a time-out scores 0, but under the decided Score a death keeps what was grown, so the two Scores' Specials compare best per attempt.`);
  L.push(`- **×** is as in the table above, over clears. **Share of the Game** is each Round's average over clears as a share of the sum over Rounds ${rows[0].round.round}–${rows[rows.length - 1].round.round}: how much that Round counts in a Game that clears every one of them.`);
  L.push('');
  L.push('| Round | Kind | Today: over clears / per attempt | Decided: over clears / per attempt | Today × | Decided × | Today: share of the Game | Decided: share of the Game |');
  L.push('|' + '---|'.repeat(8));
  rows.forEach((row, k) => {
    const r = row.round;
    const o = pick(row, 'oldScore');
    const n = pick(row, 'score');
    L.push(`| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${f0(o.mean)} / ${f0(o.perAttempt)} | ${f0(n.mean)} / ${f0(n.perAttempt)} | ${x(ratio.old[k])} | ${x(ratio.now[k])} | ${sh(share.old[k])} | ${sh(share.now[k])} |`);
  });
  L.push('');
  return L;
}

// Plain flags for spikes and drift. Spikes compare each regular Round with the regular Round before it,
// since the ramp carries on past a Special Round from where it was.
function standouts(rows) {
  const out = [];
  const regular = rows.filter((r) => r.round.kind === 'regular');
  for (let k = 1; k < regular.length; k++) {
    const [a, b] = [regular[k - 1], regular[k]];
    const drops = SKILLS.filter((s) => a.bySkill[s].clearRate - b.bySkill[s].clearRate >= 0.15);
    if (drops.length) {
      out.push(`Difficulty spike, Round ${a.round.round} → ${b.round.round}: clear rate ${drops.map((s) => `${s} ${pct(a.bySkill[s].clearRate)} → ${pct(b.bySkill[s].clearRate)}`).join(', ')}.`);
    }
  }
  const drift = rows.filter((r) => r.drift.longestMedian > r.round.goalLength);
  if (drift.length) {
    out.push(
      `Bot drift: in Rounds ${drift.map((r) => r.round.round).join(', ')} the longest Bot typically ends above the Goal Length (${drift.map((r) => `${f0(r.drift.longestMedian)} vs ${r.round.goalLength}`).join('; ')}), though the mix's longest Bot starts at ${drift.map((r) => r.drift.startLongest).join(', ')}.`,
    );
  }
  const shaky = rows.filter((r) => r.goodClearsNoLimit < 0.9);
  if (shaky.length) out.push(`The Good Simulated Player clears under 90% even without a time limit in Rounds ${shaky.map((r) => `${r.round.round} (${pct(r.goodClearsNoLimit)})`).join(', ')}, so those Target Times are medians over its clears only.`);
  for (const row of rows) {
    const r = row.round;
    if (r.aimSeconds && row.targetTime && (row.targetTime > r.aimSeconds * 1.4 || row.targetTime < r.aimSeconds * 0.6)) out.push(`Round ${r.round}: Target Time ${f0(row.targetTime)} s is far from the ${r.aimSeconds} s this draft aimed for.`);
  }
  return out.length ? out : ['Nothing flagged automatically.'];
}

// rounds.json, one Bot group per line so the table stays readable.
function formatTable(table) {
  const lines = ['{', `  "about": ${JSON.stringify(table.about)},`, '  "rounds": ['];
  table.rounds.forEach((r, i) => {
    const { bots, targetTime, ...rest } = r;
    const head = Object.entries(rest).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ');
    lines.push('    {');
    lines.push(`      ${head},`);
    lines.push('      "bots": [');
    bots.forEach((g, j) => lines.push(`        { "skill": ${JSON.stringify(g.skill)}, "count": ${g.count}, "length": [${g.length[0]}, ${g.length[1]}] }${j < bots.length - 1 ? ',' : ''}`));
    lines.push('      ],');
    lines.push(`      "targetTime": ${JSON.stringify(targetTime)}`);
    lines.push(`    }${i < table.rounds.length - 1 ? ',' : ''}`);
  });
  lines.push(table.formulaTargetTimes ? '  ],' : '  ]');
  if (table.formulaTargetTimes) lines.push(`  "formulaTargetTimes": ${JSON.stringify(table.formulaTargetTimes)}`);
  lines.push('}', '');
  return lines.join('\n');
}
