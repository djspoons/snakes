// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Round simulation (spec section 13). Simulated Players at Easy, Medium, Good and Expert play every Round many times
// from fixed seeds, in parallel worker threads. Writes Target Time into docs/spec/rounds.json and a Markdown
// report into research/reports/. Same seeds, same results. Run it after any change to rules, Bots, the table or
// the Score. It scores every run with the game's own Score (spec 7), so the report shows the points per Round.
//
//   npm run round-sim                       # 100 runs per Round and skill, Rounds 1-30
//   npm run round-sim -- --runs 20          # quick check
//   options: --runs N  --rounds 1-30  --workers N (default: one per core)  --no-write (leave rounds.json and the report alone)
//            --keep-table (judge every Round against the Target Times play reads now, and write only the report; not with --compare)
//            --compare (also play every Round with no Power-ups, on the same seeds, and compare: spec 13)
//   The number of workers doesn't change the results.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { roundSettings, runRound, measuredTargetTime, TARGET_TIME_CALIBRATION } from '../src/logic/rounds.js';
import { playRound, roundPoints, SPEED_POINTS } from '../src/logic/game.js';
import { BOT_LIMIT_FRAC, HIT_SCALE } from '../src/logic/rules.js';

const SKILLS = ['easy', 'medium', 'good', 'expert'];
const SKILL_LETTERS = 'E / M / G / X'; // the skills' initials, in SKILLS order, for the report's headers
// Each Round is judged on the skill that realistically plays it (spec 13, issue 123): Medium up to MEDIUM_JUDGES_TO,
// Good up to GOOD_JUDGES_TO, Expert after.
const MEDIUM_JUDGES_TO = 14;
const GOOD_JUDGES_TO = 19;
const judgeOf = (n) => (n <= MEDIUM_JUDGES_TO ? 'medium' : n <= GOOD_JUDGES_TO ? 'good' : 'expert');
const skillName = (k) => k[0].toUpperCase() + k.slice(1);
const TIMEOUT_MAX = 0.05; // a regular Round's time limit only stops a stalled Round: at most this share of its judge's runs time out …
const TIMEOUT_CHECKED_TO = 19; // … up to this Round. Past it, a Round that beats Expert slowly may end by its time limit.
// How far Games should reach (issue 123): the share of a skill's Games that reach Round n, as a band.
const REACH_TARGETS = [
  { skill: 'good', round: 15, band: [0, 0.49], text: "fewer than half of Good's Games reach Round 15" },
  { skill: 'expert', round: 20, band: [0.35, 0.65], text: "about half of Expert's Games end by Round 20" },
  { skill: 'expert', round: 25, band: [0.05, 0.2], text: "about 1 in 10 of Expert's Games reach Round 25" },
  { skill: 'expert', round: 30, band: [0, 0.05], text: "almost none of Expert's Games reach Round 30" },
];
const CAP_FACTOR = 5; // safety cap on simulated time: 5× the Round's aimed clear time, counts as not cleared
const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(here, '..');
const TABLE = path.join(REPO, 'docs/spec/rounds.json');

// The world seed for run i of Round n. Every skill plays the same seeds, so they face the same starts.
const seedFor = (n, i) => (Math.imul(n, 100003) + Math.imul(i + 1, 7919) + 12345) >>> 0;

if (!isMainThread) {
  parentPort.on('message', (task) => {
    if (task === 'done') process.exit(0);
    const r = runRound(task.round, task.skill, task.seed, task.cap);
    parentPort.postMessage({ key: task.key, ...r });
  });
} else {
  main();
}

function parseArgs() {
  const a = process.argv.slice(2);
  const opt = { runs: 100, rounds: [1, 30], workers: availableParallelism(), write: true, keep: false, compare: false };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--runs') opt.runs = Number(a[++i]);
    else if (a[i] === '--rounds') opt.rounds = a[++i].split('-').map(Number);
    else if (a[i] === '--workers') opt.workers = Number(a[++i]);
    else if (a[i] === '--no-write') opt.write = false;
    else if (a[i] === '--keep-table') opt.keep = true;
    else if (a[i] === '--compare') opt.compare = true;
  }
  if (opt.rounds.length === 1) opt.rounds.push(opt.rounds[0]);
  // --compare measures each side's own Target Times; --keep-table measures none. Together they'd judge the two sides
  // on different footings, so they don't combine.
  if (opt.keep && opt.compare) {
    console.error('--keep-table and --compare don\'t combine: --compare judges each side on its own measured Target Times.');
    process.exit(2);
  }
  return opt;
}

async function main() {
  const opt = parseArgs();
  const commit = gitCommit();
  const table = JSON.parse(readFileSync(TABLE, 'utf8'));
  const tableNone = structuredClone(table); // --compare's run with no Power-ups keeps its own Target Times
  const before = targetTimesOf(table); // the Target Times as they were, before this run writes any
  const rounds = [];
  for (let n = opt.rounds[0]; n <= opt.rounds[1]; n++) rounds.push(roundSettings(table, n));
  const roundsNone = rounds.map((r) => ({ ...r, powerUps: {} }));

  // Longest Rounds first so the workers finish together.
  const tasks = [];
  for (const [variant, rs] of opt.compare ? [['with', rounds], ['none', roundsNone]] : [['with', rounds]]) {
    for (const r of rs) {
      for (const skill of SKILLS) {
        for (let i = 0; i < opt.runs; i++) {
          // A regular Round runs to its Goal or the safety cap, a Special Round to its bell.
          const cap = r.kind === 'regular' ? CAP_FACTOR * r.aimSeconds : r.bellSeconds;
          tasks.push({ key: `${variant}|${r.round}|${skill}|${i}`, round: r, skill, seed: seedFor(r.round, i), cap });
        }
      }
    }
  }
  tasks.sort((x, y) => y.cap * (y.round.bots.length + 1) - x.cap * (x.round.bots.length + 1));

  console.log(`Round simulation: Rounds ${opt.rounds[0]}-${opt.rounds[1]}, ${opt.runs} runs per Round and skill, ${opt.workers} workers, ${tasks.length} runs`);
  const t0 = Date.now();
  const all = new Map();
  await new Promise((resolve, reject) => {
    let next = 0;
    let done = 0;
    let lastLog = 0;
    for (let k = 0; k < opt.workers; k++) {
      const wk = new Worker(fileURLToPath(import.meta.url));
      wk.on('error', reject);
      const feed = () => wk.postMessage(next < tasks.length ? tasks[next++] : 'done');
      wk.on('message', (m) => {
        all.set(m.key, m);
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
  // Each variant's results under the keys summarize reads: `n|skill|i`.
  const resultsOf = (variant) => new Map([...all].filter(([k]) => k.startsWith(`${variant}|`)).map(([k, v]) => [k.slice(variant.length + 1), v]));
  const results = resultsOf('with');

  // This run's Target Times go into the table first, so that a Round the Good Simulated Player never cleared is
  // estimated, and every Round scored, against the table play will read once it is written. --keep-table judges
  // against the table as play reads it now, and leaves it alone.
  if (!opt.keep) measureInto(table, rounds, opt, results);
  const rows = rounds.map((r) => summarize(r, table, opt, results));
  for (const row of rows) printRow(row);
  printScores(rows);
  // --compare: the same Rounds with no Power-ups, against their own Target Times, never written.
  let none = null;
  if (opt.compare) {
    const resultsNone = resultsOf('none');
    measureInto(tableNone, roundsNone, opt, resultsNone);
    none = { rows: roundsNone.map((r) => summarize(r, tableNone, opt, resultsNone)), before, after: targetTimesOf(tableNone) };
    for (const line of comparisonChecks(rows, none.rows).lines) console.log(line);
  }

  if (opt.write) {
    if (!opt.keep) writeFileSync(TABLE, formatTable(table));
    const date = new Date().toISOString().slice(0, 10);
    // A second run on the same day gets -2, -3… so earlier reports are kept.
    let out = path.join(REPO, 'research/reports', `round-sim-${date}.md`);
    for (let n = 2; existsSync(out); n++) out = path.join(REPO, 'research/reports', `round-sim-${date}-${n}.md`);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, report(rows, opt, wallMin, commit, none));
    console.log(opt.keep ? `Wrote the report to ${path.relative(REPO, out)}` : `Wrote Target Times to ${path.relative(REPO, TABLE)} and the report to ${path.relative(REPO, out)}`);
  }
  console.log(`Done in ${wallMin.toFixed(1)} min`);
}

// Writes this run's measured Target Times into `table` (spec 13): a regular table row's targetTime. A formula
// Round's Target Time is always estimated (spec 6.4), so its measured one goes only into the report.
function measureInto(table, rounds, opt, results) {
  for (const r of rounds) {
    if (r.kind !== 'regular') continue; // a Special Round runs to its bell, with no Target Time
    const t = table.rounds.find((x) => x.round === r.round);
    if (t) t.targetTime = measuredTargetTime(goodClearTimes(r, opt, results));
  }
}
// Every measured Target Time in a table, by Round number.
function targetTimesOf(table) {
  const out = {};
  for (const r of table.rounds) if (r.kind === 'regular') out[r.round] = r.targetTime;
  return out;
}

const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const p = (s.length - 1) * q;
  const lo = Math.floor(p);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (p - lo);
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// What every Round needs from its runs: clear rates and times, failures, Bot Lengths, and the points the game
// would give each run (spec 7), through its own playRound and roundPoints. A regular Round's Target Time and time
// limit are the ones play will read once this run's targetTime is written; `table` already holds them.
const goalOf = (r) => r.goalLength ?? r.botLimitBase; // a Special Round's botLimitBase stands in for a Goal in the Bot Length limit
const runsOf = (round, skill, opt, results) => Array.from({ length: opt.runs }, (_, i) => results.get(`${round.round}|${skill}|${i}`));
// The Good Simulated Player's clear times (the run is the same with or without a time limit).
const goodClearTimes = (round, opt, results) => runsOf(round, 'good', opt, results).filter((r) => r.outcome === 'cleared').map((r) => r.time);
function summarize(round, table, opt, results) {
  const runs = opt.runs;
  const special = round.kind !== 'regular';
  const get = (skill) => runsOf(round, skill, opt, results);
  const good = get('good');
  const goodClears = goodClearTimes(round, opt, results);
  const measured = special ? null : measuredTargetTime(goodClears);
  const c = playRound(table, special || opt.keep || round.fromFormula ? round : { ...round, targetTime: measured }); // a formula Round's is estimated
  const limit = c.limit;
  // How each run ends, as play would end it: a regular run still going at the time limit times out there,
  // whatever ended it later (a clear, a death or the safety cap).
  const ending = (r) => (!special && limit != null && r.time > limit ? 'timeout' : r.outcome);
  const bySkill = {};
  for (const skill of SKILLS) {
    const rs = get(skill);
    const fails = { headon: 0, body: 0, bite: 0, timeout: 0, cap: 0 };
    const times = [];
    let reached = 0; // clears within the limit, or a Special Round's runs that reached the bell
    for (const r of rs) {
      const e = ending(r);
      if (e === 'cleared') times.push(r.time);
      if (e === 'cleared' || e === 'bell') reached++;
      else if (e === 'died') fails[r.cause]++;
      else fails[e]++;
    }
    bySkill[skill] = {
      score: scoreRuns(c, rs, ending),
      clearRate: reached / runs,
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
    runs,
    measured,
    target: c.target,
    limit,
    goodClearsNoLimit: goodClears.length / runs,
    bySkill,
    // Bot Lengths when the Good Simulated Player's run ended (about Target Time into the Round, or at the bell).
    drift: {
      startLongest: Math.max(...round.bots.map((g) => g.length[1])),
      longestMedian: quantile(good.map((r) => r.botLongest), 0.5),
      longestMax: Math.max(...good.map((r) => r.botLongest)),
      medianBot: quantile(good.map((r) => r.botMedian), 0.5),
    },
    // The Bot Length limit's target (spec 4.9), over every Simulated Player's clears (a Special Round's runs that
    // reached the bell): no Bot longer than the Goal Length (a Special Round's botLimitBase), and how often some
    // Bot is still longer than the Player at the end.
    atClear: (() => {
      const ends = all.filter((r) => r.outcome === (special ? 'bell' : 'cleared'));
      return {
        clears: ends.length,
        overGoal: ends.filter((r) => r.botLongest > goalOf(round)).length,
        overPlayer: ends.filter((r) => r.botsLongerThanPlayer > 0).length,
      };
    })(),
    fails: SKILLS.reduce((acc, s) => {
      for (const [k, v] of Object.entries(bySkill[s].fails)) acc[k] = (acc[k] ?? 0) + v;
      return acc;
    }, {}),
    bouncesPerRun: mean(all.map((r) => r.bounces)),
    bittenPerRun: mean(all.map((r) => r.bitten)),
    // Power-ups eaten per run, over all four skills, and the Player's deaths, with how many were caused by a
    // Snake that had an ability (spec 13).
    powerUps: { player: mean(all.map((r) => r.powerUpsPlayer)), bots: mean(all.map((r) => r.powerUpsBots)) },
    deaths: { all: all.filter((r) => r.outcome === 'died').length, byAbility: all.filter((r) => r.outcome === 'died' && r.byAbility).length },
  };
}

// The game's points (spec 7) for one skill's runs. A regular Round averages over its clears (within the time
// limit) only; a Special Round over every run, since it scores at the bell and at a death.
// perAttempt: the average over every run, a run that scores nothing counting as 0.
function scoreRuns(c, rs, ending) {
  const scored = rs.map((r) => roundPoints(c, ending(r), r.time, r.playerL)).filter(Boolean);
  if (!scored.length) return { runs: 0, mean: null, perAttempt: 0, gained: null, speed: null, mult: c.mult, fastShare: 0 };
  const m = mean(scored.map((p) => p.total));
  return {
    runs: scored.length,
    mean: m,
    perAttempt: (m * scored.length) / rs.length,
    gained: mean(scored.map((p) => p.gained)),
    speed: mean(scored.map((p) => p.speed)),
    mult: c.mult,
    fastShare: scored.filter((p) => p.speed > 0).length / scored.length,
  };
}

// For each Round, the average of the skill it's judged on (skillOf, by default judgeOf) × what it's compared with, on
// that same skill: a regular Round with the regular Round before it (the ramp skips the Specials), a Special Round
// with the Round just before it. --compare keeps #87's checks on Medium.
const judged = (row) => row.bySkill[judgeOf(row.round.round)].score;
const MEDIUM = () => 'medium';
function scoreRatios(rows, skillOf = judgeOf) {
  return rows.map((row, k) => {
    const skill = skillOf(row.round.round);
    const before = row.round.kind === 'regular' ? rows.slice(0, k).reverse().find((r) => r.round.kind === 'regular') : rows[k - 1];
    const a = before?.bySkill[skill].score.mean;
    const b = row.bySkill[skill].score.mean;
    return a && b != null ? b / a : null;
  });
}

// Each Round's share of the whole Game: its judge's average ÷ the sum of them over every Round run.
function scoreShares(rows) {
  const total = rows.reduce((a, row) => a + (judged(row).mean ?? 0), 0);
  return rows.map((row) => (total ? (judged(row).mean ?? 0) / total : null));
}

// The share of a skill's Games that reach each Round (issue 123): every regular Round before it cleared, taking each
// Round's clear rate as the chance of clearing it. A Special Round never ends the Game. Only from Round 1.
function reachOf(rows) {
  if (rows[0].round.round !== 1) return null;
  const out = new Map();
  const p = Object.fromEntries(SKILLS.map((k) => [k, 1]));
  for (const row of rows) {
    out.set(row.round.round, { ...p });
    if (row.round.kind === 'regular') for (const k of SKILLS) p[k] *= row.bySkill[k].clearRate;
  }
  return out;
}

function printScores(rows) {
  const ratios = scoreRatios(rows);
  let total = 0;
  console.log('Points per Round (spec 7):');
  rows.forEach((row, k) => {
    const s = judged(row);
    const who = skillName(judgeOf(row.round.round));
    total += s.mean ?? 0;
    console.log(
      `  Round ${row.round.round} (${row.round.kind}): average ${SKILL_LETTERS.replaceAll(' ', '')} ${SKILLS.map((x) => f0(row.bySkill[x].score.mean)).join('/')}` +
        (s.mult ? ` | ${who} ${f0(s.gained)} grown × ${s.mult}` : ` | ${who} ${f0(s.gained)} grown + ${f0(s.speed)} speed`) +
        (ratios[k] ? `, ×${ratios[k].toFixed(2)}` : '') + `, Game so far ${f0(total)}`,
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
    `Round ${row.round.round} (${row.round.kind}): ` + (row.round.kind === 'regular' ? `Target ${f0(row.target)} s` : `bell ${row.limit} s`) +
      (row.limit && row.round.kind === 'regular' ? `, limit ${f0(row.limit)} s` : '') +
      ` | clear ${SKILL_LETTERS.replaceAll(' ', '')} ${SKILLS.map((k) => pct(s[k].clearRate)).join('/')}` +
      ` | median clear ${SKILL_LETTERS.replaceAll(' ', '')} ${SKILLS.map((k) => f0(s[k].median)).join('/')} s` +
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

function report(rows, opt, wallMin, commit, none) {
  const L = [];
  L.push(`# Round simulation report, ${new Date().toISOString().slice(0, 10)}`);
  L.push('');
  L.push(
    `Simulated Players at Easy, Medium, Good and Expert played Rounds ${opt.rounds[0]}–${opt.rounds[1]} of the v1 Round table ([\`docs/spec/rounds.json\`](../../docs/spec/rounds.json); Rounds beyond 10 come from the formula in spec section 6.3), with the game's logic in [\`src/logic/\`](../../src/logic/).`,
  );
  L.push('');
  L.push(`- **Runs:** ${opt.runs} per Round and Simulated Player skill (${opt.runs * SKILLS.length * rows.length} in all), ${opt.workers} worker threads, ${wallMin.toFixed(1)} min wall time.`);
  L.push(`- **Seeds:** run *i* of Round *n* uses world seed \`(n·100003 + (i+1)·7919 + 12345) mod 2³²\`; all four skills play the same seeds. Rerunning gives the same numbers.`);
  L.push(`- **Rules:** v1's rules (spec section 4): size decides with a ${Math.round((1 - HIT_SCALE) * 100)}% collision margin (a longer hitter Bites; a hitter that is shorter or exactly as long **bounces off**), Head-on won by the longer Snake, the Boost budget, v1's speeds and turn rates.`);
  if (rows.some((r) => powerUpsLabel(r.round.powerUps))) {
    L.push(`- **Power-ups:** each Round's own mix, from its \`powerUps\` counts (${rows.filter((r) => powerUpsLabel(r.round.powerUps)).map((r) => `${r.round.round}: ${powerUpsLabel(r.round.powerUps)}`).join('; ')}), as the game plays them (spec 4.10, [\`src/logic/power-ups.js\`](../../src/logic/power-ups.js)). Bots and the Simulated Player go after them alike, by skill.`);
  }
  L.push(
    opt.keep
      ? `- **Target Time** is the one play reads now (\`--keep-table\`): the table's measured one × calibration factor **${TARGET_TIME_CALIBRATION}**, or for a Round with none, the estimate from its \`aimSeconds\` (spec 6.4). This run writes no Target Times. Time limits are the Round's multiple of Target Time.`
      : `- **Target Time** in a table Round = median clear time of the Good Simulated Player × calibration factor **${TARGET_TIME_CALIBRATION}**, as play reads it once this run is written. In a formula Round it is always the estimate from its \`aimSeconds\` (spec 6.4): the median measured here is only reported, and flagged when far from \`aimSeconds\`. Time limits are the Round's multiple of Target Time.`,
  );
  L.push(`- **Judged on:** each Round is judged on the skill that realistically plays it: Medium for Rounds up to ${MEDIUM_JUDGES_TO}, Good up to ${GOOD_JUDGES_TO}, Expert after ([#123](https://github.com/djspoons/snakes/issues/123)).`);
  L.push(`- **Special Rounds** have no Goal Length: each run plays to the Round's bell, or until the Snake dies.`);
  L.push(`- **Safety cap:** a run of a regular Round stops after ${CAP_FACTOR}× the Round's aimed clear time and counts as not cleared.`);
  L.push(`- **Commit:** \`${commit}\`.`);
  L.push(`- The Round table is a **first draft to tune**; these numbers are for reading the shape of the ramp, not final values.`);
  L.push('');
  L.push(`| Round | Kind | Start → Goal | Bot mix (count, skill, Length) | Food | Time limit (or bell) | Target Time | Clear rate (or reached the bell) ${SKILL_LETTERS} | Clear time, median (p25–p75): Easy | Medium | Good | Expert | Bots at end: longest (max) / median | At clear (or the bell): a Bot over the Goal / a Bot longer than the Player | Failures: Head-on / Bitten / time out / cap | Per run: Player bounces / times Bitten |`);
  L.push('|' + '---|'.repeat(16));
  for (const row of rows) {
    const r = row.round;
    const s = row.bySkill;
    const t = (k) => (s[k].median == null ? '–' : `${f0(s[k].median)} (${f0(s[k].p25)}–${f0(s[k].p75)})`);
    const fl = row.fails;
    const headon = fl.headon + fl.body; // body deaths only happen under "hitter dies"
    L.push(
      `| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${r.startLength} → ${r.goalLength ?? `(${r.botLimitBase})`} | ${mixLabel(r.bots)} | ${r.food}× | ${r.kind !== 'regular' ? `bell ${r.bellSeconds} s` : r.timeLimitFactor ? `${r.timeLimitFactor}× Target = ${f0(row.limit)} s` : 'none'} | ${row.target == null ? '–' : `${f0(row.target)} s`} | ${SKILLS.map((k) => pct(s[k].clearRate)).join(' / ')} | ${t('easy')} | ${t('medium')} | ${t('good')} | ${t('expert')} | ${f0(row.drift.longestMedian)} (${f0(row.drift.longestMax)}) / ${f0(row.drift.medianBot)} | ${pct(row.atClear.overGoal / (row.atClear.clears || 1))} / ${pct(row.atClear.overPlayer / (row.atClear.clears || 1))} | ${headon} / ${fl.bite} / ${fl.timeout} / ${fl.cap} | ${row.bouncesPerRun.toFixed(1)} / ${row.bittenPerRun.toFixed(1)} |`,
    );
  }
  L.push('');
  L.push('\\* from the formula, not the table. Times are in seconds. Clear rates count a clear after the time limit as a time out. A Special Round has no Goal: in brackets is its `botLimitBase`, which stands in for a Goal Length in the Bot Length limit only, and its clear rate is the share of runs that reached the bell. "Bots at end" is the Bot Lengths when the Good Simulated Player\'s run ended (about Target Time in, or at the bell), median over runs, with the largest seen in brackets; compare with the Round\'s Start and Goal and with the mix. Bots grow toward a Length limit of ' + BOT_LIMIT_FRAC * 100 + '% of the Goal Length with diminishing returns. "At clear" is over every Simulated Player\'s clears (in a Special Round, its runs that reached the bell): the share with a Bot longer than the Goal Length (the target is none) and the share with a Bot still longer than the Player. Failures are summed over all four skills; "Bitten" means Bitten down to nothing. Bounces and times Bitten (any Bite, fatal or not) are per run, averaged over all four skills.');
  L.push('');
  L.push(...scoreSection(rows));
  L.push(...reachSection(rows));
  L.push(...powerUpSection(rows));
  if (none) L.push(...comparisonSection(rows, none));
  L.push('## What stands out');
  L.push('');
  for (const line of standouts(rows)) L.push(`- ${line}`);
  L.push('');
  return L.join('\n');
}

// The game's points (spec 7), Round by Round.
function scoreSection(rows) {
  const L = [];
  const ratios = scoreRatios(rows);
  const shares = scoreShares(rows);
  L.push('## Points per Round');
  L.push('');
  L.push(`Each run is scored as the game scores it (spec 7), with the game's own \`roundPoints\`:`);
  L.push('');
  L.push(`- **A regular Round** earns the Length gained (final Length − Start Length) plus a speed bonus of ${SPEED_POINTS} for each whole second the clear time, rounded up, beats Target Time, rounded down. The average is over clears within the time limit only.`);
  L.push(`- **A Special Round** runs to its bell with no Goal, and earns the Length gained × 1 + which Special it is (×2 at Round 4, ×3 at Round 8, …). A death before the bell keeps what was grown. The average is over every run.`);
  L.push(`- **Judged on** is the skill each Round is judged on (Medium up to Round ${MEDIUM_JUDGES_TO}, Good up to ${GOOD_JUDGES_TO}, Expert after). The columns after it are that skill's.`);
  L.push(`- **×** compares the judging skill's average with its own average in the regular Round before it, for a regular Round (the ramp skips the Specials), and in the Round just before it, for a Special Round. **Game so far** adds up each Round's judged average from Round ${rows[0].round.round}, and **Share of the Game** is each Round's part of the total over Rounds ${rows[0].round.round}–${rows[rows.length - 1].round.round}.`);
  L.push('');
  L.push(`| Round | Kind | Target Time or bell | Average points ${SKILL_LETTERS} | Judged on | Grown + speed, or grown × multiplier | Runs scored, and with a speed bonus (or reached the bell) | Per attempt | × | Game so far | Share of the Game |`);
  L.push('|' + '---|'.repeat(11));
  let total = 0;
  rows.forEach((row, k) => {
    const r = row.round;
    const judge = judgeOf(r.round);
    const s = row.bySkill[judge].score;
    total += s.mean ?? 0;
    const special = r.kind !== 'regular';
    L.push(
      `| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${special ? `bell ${r.bellSeconds} s` : `${f0(row.target)} s`} | ${SKILLS.map((x) => f0(row.bySkill[x].score.mean)).join(' / ')} | ${skillName(judge)} | ${special ? `${f0(s.gained)} × ${s.mult}` : `${f0(s.gained)} + ${f0(s.speed)}`} | ${s.runs}, ${pct(special ? row.bySkill[judge].clearRate : s.fastShare)} | ${f0(s.perAttempt)} | ${ratios[k] ? `×${ratios[k].toFixed(2)}` : '–'} | ${f0(total)} | ${shares[k] == null ? '–' : `${(shares[k] * 100).toFixed(1)}%`} |`,
    );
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
  const drift = rows.filter((r) => r.drift.longestMedian > goalOf(r.round));
  if (drift.length) {
    out.push(
      `Bot drift: in Rounds ${drift.map((r) => r.round.round).join(', ')} the longest Bot typically ends above the Goal Length (${drift.map((r) => `${f0(r.drift.longestMedian)} vs ${goalOf(r.round)}`).join('; ')}), though the mix's longest Bot starts at ${drift.map((r) => r.drift.startLongest).join(', ')}.`,
    );
  }
  const shaky = regular.filter((r) => r.goodClearsNoLimit < 0.9);
  if (shaky.length) out.push(`The Good Simulated Player clears under 90% even without a time limit in Rounds ${shaky.map((r) => `${r.round.round} (${pct(r.goodClearsNoLimit)})`).join(', ')}, so those Target Times are medians over its clears only.`);
  for (const row of regular) {
    const r = row.round;
    if (row.measured && (row.measured > r.aimSeconds * 1.4 || row.measured < r.aimSeconds * 0.6)) out.push(`Round ${r.round}: the Good Simulated Player's median clear time, ${f0(row.measured)} s, is far from the ${r.aimSeconds} s this draft aimed for.`);
  }
  for (const [n, broken] of pointsRules(rows)) {
    if (broken.length) out.push(`Round ${n}, points: ${broken.map((b) => b.text).join('; ')}.`);
  }
  // The time limit only stops a stalled Round (issue 123).
  for (const row of regular.filter((x) => x.round.round <= TIMEOUT_CHECKED_TO)) {
    const judge = judgeOf(row.round.round);
    const share = row.bySkill[judge].fails.timeout / row.runs;
    if (Math.round(share * 100) > TIMEOUT_MAX * 100) out.push(`Round ${row.round.round}, time-outs: ${pct(share)} of the ${skillName(judge)} Simulated Player's runs, over ${pct(TIMEOUT_MAX)}.`);
  }
  const reach = reachOf(rows);
  for (const t of REACH_TARGETS) {
    const x = reach?.get(t.round)?.[t.skill];
    if (x == null) continue;
    if (Math.round(x * 100) < t.band[0] * 100 || Math.round(x * 100) > t.band[1] * 100) {
      out.push(`Games: ${pct(x)} of ${skillName(t.skill)}'s Games reach Round ${t.round}, outside ${pct(t.band[0])}–${pct(t.band[1])} (the aim: ${t.text}).`);
    }
  }
  return out.length ? out : ['Nothing flagged automatically.'];
}

// The share of each skill's Games that reach each Round (issue 123), and the aims for it.
function reachSection(rows) {
  const reach = reachOf(rows);
  if (!reach) return [];
  const L = [];
  L.push('## How far Games reach');
  L.push('');
  L.push(`The share of each Simulated Player's Games that reach each Round: every regular Round before it cleared within its time limit, taking each Round's clear rate above as the chance of clearing it. A Special Round never ends the Game. The aims ([#123](https://github.com/djspoons/snakes/issues/123)): ${REACH_TARGETS.map((t) => `${t.text} (${pct(t.band[0])}–${pct(t.band[1])} reach Round ${t.round})`).join('; ')}.`);
  L.push('');
  L.push(`| Round | Kind | Games that reach it: ${SKILL_LETTERS} |`);
  L.push('|---|---|---|');
  for (const row of rows) {
    const r = row.round;
    const x = reach.get(r.round);
    L.push(`| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${SKILLS.map((k) => pct(x[k])).join(' / ')} |`);
  }
  L.push('');
  return L;
}

// Power-ups eaten and the Player's deaths by a Snake with an ability, for each Round (spec 13, issue 78).
function powerUpSection(rows) {
  const L = [];
  L.push('## Power-ups');
  L.push('');
  L.push(`Power-ups eaten are per run, averaged over all four skills. Player deaths count every run's death at all four skills; "by a Snake with an ability" means the Snake that won the Head-on or made the Bite had a Power-up's ability at that moment.`);
  L.push('');
  L.push('| Round | Kind | Power-ups | Eaten per run: Player / Bots | Player deaths | By a Snake with an ability |');
  L.push('|' + '---|'.repeat(6));
  for (const row of rows) {
    const r = row.round;
    L.push(
      `| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${powerUpsLabel(r.powerUps) || 'none'} | ${row.powerUps.player.toFixed(1)} / ${row.powerUps.bots.toFixed(1)} | ${row.deaths.all} | ${row.deaths.byAbility} (${pct(share(row.deaths.byAbility, row.deaths.all))}) |`,
    );
  }
  L.push('');
  L.push('\\* from the formula, not the table.');
  L.push('');
  return L;
}

// ---- --compare: this run against the same Rounds with no Power-ups (spec 13, issue 87). The checks:
// - the Medium clear rate drops more than CLEAR_DROP in a regular Round;
// - the points per Round break a rule of #27 that held with no Power-ups: a regular Round's Medium average at least
//   LEVEL times the regular Round before it (closer than that is level: the speed bonus moves that much between
//   runs, with Target Time: spec 13, issue 116), but no more than JUMP times it; a Special Round's SPECIAL_RATIO times the Round
//   before it, and above the regular Round after it;
// - either "at clear" share rises more than AT_CLEAR_RISE.
const CLEAR_DROP = 0.1; // both compared in whole points, so exactly 10 points doesn't trip
const AT_CLEAR_RISE = 0.05;
const LEVEL = 0.95; // compared in hundredths, so ×0.95 is level
const JUMP = 1.5;
const SPECIAL_RATIO = [1.3, 1.6];
const PU_NAMES = { speed: 'Super Speed', magnet: 'Super Magnet', fangs: 'Fangs', scales: 'Scales' };
// A Round's powerUps counts in words: "2 Super Speed + 1 Fangs"; empty with none.
const powerUpsLabel = (counts) => Object.entries(counts ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${PU_NAMES[k]}`).join(' + ');
const share = (n, d) => n / (d || 1);
const pts = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}`;

// Which of #27's rules each Round breaks, by Round number.
function pointsRules(rows, skillOf = judgeOf) {
  const ratios = scoreRatios(rows, skillOf);
  const out = new Map();
  rows.forEach((row, k) => {
    const broken = [];
    const x = ratios[k];
    const mean = (r) => r.bySkill[skillOf(row.round.round)].score.mean; // the Special and the Round after it, on one skill
    if (row.round.kind === 'regular') {
      if (x != null && Math.round(x * 100) < LEVEL * 100) broken.push({ rule: 'fewer', text: `fewer points than the regular Round before it (×${x.toFixed(2)}, under ×${LEVEL})` });
      if (x != null && x > JUMP) broken.push({ rule: 'jump', text: `a big jump from the regular Round before it (×${x.toFixed(2)})` });
    } else {
      if (x != null && (x < SPECIAL_RATIO[0] || x > SPECIAL_RATIO[1])) broken.push({ rule: 'ratio', text: `×${x.toFixed(2)} the Round before it, outside ${SPECIAL_RATIO.join('–')}` });
      const next = rows.slice(k + 1).find((r) => r.round.kind === 'regular');
      if (next && mean(row) != null && mean(next) != null && mean(row) <= mean(next)) broken.push({ rule: 'above', text: `not above Round ${next.round.round} after it (${f0(mean(row))} vs ${f0(mean(next))})` });
    }
    out.set(row.round.round, broken);
  });
  return out;
}

function comparisonChecks(rows, rowsNone) {
  const lines = [];
  let tripped = false;
  const rulesWith = pointsRules(rows, MEDIUM);
  const rulesNone = pointsRules(rowsNone, MEDIUM);
  rows.forEach((row, k) => {
    const n = rowsNone[k];
    const r = row.round;
    if (r.kind === 'regular') {
      const drop = n.bySkill.medium.clearRate - row.bySkill.medium.clearRate;
      if (Math.round(drop * 100) > CLEAR_DROP * 100) {
        tripped = true;
        lines.push(`Round ${r.round}: the Medium clear rate drops ${Math.round(drop * 100)} points, ${pct(n.bySkill.medium.clearRate)} → ${pct(row.bySkill.medium.clearRate)}.`);
      }
    }
    const fresh = rulesWith.get(r.round).filter((b) => !rulesNone.get(r.round).some((x) => x.rule === b.rule));
    if (fresh.length) {
      tripped = true;
      lines.push(`Round ${r.round}, points: ${fresh.map((b) => b.text).join('; ')}, which held with no Power-ups.`);
    }
    // A rule broken with none as well doesn't trip the check, but is shown, so it isn't missed.
    const old = rulesWith.get(r.round).filter((b) => !fresh.includes(b));
    if (old.length) lines.push(`Round ${r.round}, points (broken with none too, so not a trip): ${old.map((b) => b.text).join('; ')}.`);
    for (const [key, label] of [['overGoal', 'a Bot over the Goal'], ['overPlayer', 'a Bot longer than the Player']]) {
      const rise = share(row.atClear[key], row.atClear.clears) - share(n.atClear[key], n.atClear.clears);
      if (Math.round(rise * 100) > AT_CLEAR_RISE * 100) {
        tripped = true;
        lines.push(`Round ${r.round}, at clear: ${label} rises ${Math.round(rise * 100)} points, ${pct(share(n.atClear[key], n.atClear.clears))} → ${pct(share(row.atClear[key], row.atClear.clears))}.`);
      }
    }
  });
  if (!tripped) lines.push('No check trips: the playtest can go ahead.');
  else lines.push('A check trips: the Round table is retuned before the playtest.');
  return { tripped, lines };
}

function comparisonSection(rows, none) {
  const L = [];
  const rowsNone = none.rows;
  L.push('## With Power-ups against none');
  L.push('');
  L.push(`The same Rounds, seeds and Simulated Players, played again with every Round's \`powerUps\` counts emptied, so the only difference is Power-ups. Each side is scored against its own Target Times. Read each cell as **none → with**.`);
  L.push('');
  const same = Object.keys(none.after).every((n) => none.before[n] === none.after[n]);
  L.push(
    same
      ? `- **Reproduces the game without Power-ups:** the run with none measured exactly the Target Times the table held before this run (${Object.entries(none.after).map(([n, t]) => `${n}: ${t}`).join(', ')}), so Power-ups change nothing else.`
      : `- **Without Power-ups, Target Times differ from the table's** before this run: ${Object.keys(none.after).filter((n) => none.before[n] !== none.after[n]).map((n) => `Round ${n} ${none.before[n]} → ${none.after[n]}`).join(', ')}.`,
  );
  L.push(`- **Power-ups eaten** are per run, averaged over all four skills. **Player deaths** count every run's death at all four skills; "by a Snake with an ability" means the Snake that won the Head-on or made the Bite had a Power-up's ability at that moment.`);
  L.push('');
  L.push('| Round | Kind | Power-ups | Target Time | Clear rate: Medium | Clear rate: Easy / Good | Clear time, Good median | Points, Medium average (×) | At clear: a Bot over the Goal | At clear: a Bot longer than the Player | Bots at end: longest | Power-ups eaten per run: Player / Bots | Player deaths, and by a Snake with an ability |');
  L.push('|' + '---|'.repeat(13));
  const ratiosW = scoreRatios(rows, MEDIUM);
  const ratiosN = scoreRatios(rowsNone, MEDIUM);
  rows.forEach((row, k) => {
    const n = rowsNone[k];
    const r = row.round;
    const reg = r.kind === 'regular';
    const sh = (x, key) => share(x.atClear[key], x.atClear.clears);
    const ratio = (x) => (x ? ` (×${x.toFixed(2)})` : '');
    L.push(
      `| ${r.round}${r.fromFormula === false ? '' : '*'} | ${kindLabel(r.kind)} | ${powerUpsLabel(r.powerUps) || 'none'} | ${reg ? `${f0(n.target)} → ${f0(row.target)} s` : `bell ${r.bellSeconds} s`} | ${pct(n.bySkill.medium.clearRate)} → ${pct(row.bySkill.medium.clearRate)} (${pts(row.bySkill.medium.clearRate - n.bySkill.medium.clearRate)}) | ${pct(n.bySkill.easy.clearRate)} → ${pct(row.bySkill.easy.clearRate)} / ${pct(n.bySkill.good.clearRate)} → ${pct(row.bySkill.good.clearRate)} | ${reg ? `${f0(n.bySkill.good.median)} → ${f0(row.bySkill.good.median)}` : '–'} | ${f0(n.bySkill.medium.score.mean)}${ratio(ratiosN[k])} → ${f0(row.bySkill.medium.score.mean)}${ratio(ratiosW[k])} | ${pct(sh(n, 'overGoal'))} → ${pct(sh(row, 'overGoal'))} | ${pct(sh(n, 'overPlayer'))} → ${pct(sh(row, 'overPlayer'))} | ${f0(n.drift.longestMedian)} → ${f0(row.drift.longestMedian)} | ${row.powerUps.player.toFixed(1)} / ${row.powerUps.bots.toFixed(1)} | ${row.deaths.all}, ${row.deaths.byAbility} (${pct(share(row.deaths.byAbility, row.deaths.all))}) |`,
    );
  });
  L.push('');
  L.push('\\* from the formula, not the table.');
  L.push('');
  L.push('### Checks for the playtest');
  L.push('');
  L.push(`Settled in #87: the Round table is retuned before the playtest if, against the run with none, the Medium clear rate drops more than ${CLEAR_DROP * 100} points in a regular Round; the points per Round break a rule of #27 that held with none (a regular Round at least ×${LEVEL} the regular Round before it, since closer than that is within the noise, and no more than ×${JUMP}; a Special Round ×${SPECIAL_RATIO.join('–')} the Round before it and above the regular Round after it); or either "at clear" share rises more than ${AT_CLEAR_RISE * 100} points. A change in Target Time alone just replaces the old one.`);
  L.push('');
  for (const line of comparisonChecks(rows, rowsNone).lines) L.push(`- ${line}`);
  L.push('');
  return L;
}

// rounds.json, one Bot group per line so the table stays readable.
function formatTable(table) {
  const lines = ['{', `  "about": ${JSON.stringify(table.about)},`, '  "rounds": ['];
  table.rounds.forEach((r, i) => {
    const { bots, targetTime, ...rest } = r;
    // The counts (powerUps) are written spaced out, as the Bot groups are.
    const counts = (v) => (Object.keys(v).length ? `{ ${Object.entries(v).map(([k, n]) => `${JSON.stringify(k)}: ${n}`).join(', ')} }` : '{}');
    const value = (v) => (v && typeof v === 'object' ? counts(v) : JSON.stringify(v));
    const head = Object.entries(rest).map(([k, v]) => `${JSON.stringify(k)}: ${value(v)}`).join(', ');
    lines.push('    {');
    lines.push(`      ${head},`);
    lines.push('      "bots": [');
    bots.forEach((g, j) => lines.push(`        { "skill": ${JSON.stringify(g.skill)}, "count": ${g.count}, "length": [${g.length[0]}, ${g.length[1]}] }${j < bots.length - 1 ? ',' : ''}`));
    // A Special Round has no Target Time.
    if (r.kind === 'regular') {
      lines.push('      ],');
      lines.push(`      "targetTime": ${JSON.stringify(targetTime)}`);
    } else lines.push('      ]');
    lines.push(`    }${i < table.rounds.length - 1 ? ',' : ''}`);
  });
  lines.push('  ]');
  lines.push('}', '');
  return lines.join('\n');
}
