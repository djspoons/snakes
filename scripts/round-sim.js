// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Round simulation (spec section 13). Simulated Players at Easy, Medium and Good play every Round many times
// from fixed seeds, in parallel worker threads. Writes Target Time into docs/spec/rounds.json and a Markdown
// report into research/reports/. Same seeds, same results. Run it after any change to rules, Bots or the table.
//
//   npm run round-sim                       # 100 runs per Round and skill, Rounds 1-16
//   npm run round-sim -- --runs 20          # quick check
//   options: --runs N  --rounds 1-16  --workers 4  --no-write (leave rounds.json and the report alone)

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { roundSettings, runRound, TARGET_TIME_CALIBRATION } from '../src/logic/rounds.js';
import { BOT_LIMIT_FRAC, HIT_SCALE } from '../src/logic/rules.js';

const SKILLS = ['easy', 'medium', 'good'];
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
  const opt = { runs: 100, rounds: [1, 16], workers: Math.min(4, availableParallelism()), write: true };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--runs') opt.runs = Number(a[++i]);
    else if (a[i] === '--rounds') opt.rounds = a[++i].split('-').map(Number);
    else if (a[i] === '--workers') opt.workers = Number(a[++i]);
    else if (a[i] === '--no-write') opt.write = false;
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
        tasks.push({ key: `${r.round}|${skill}|${i}`, round: r, skill, seed: seedFor(r.round, i), cap: CAP_FACTOR * r.aimSeconds });
      }
    }
  }
  tasks.sort((x, y) => y.round.aimSeconds * (y.round.bots.length + 1) - x.round.aimSeconds * (x.round.bots.length + 1));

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
      wk.on('message', (m) => {
        results.set(m.key, m);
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

  const rows = rounds.map((r) => summarise(r, opt.runs, results));
  for (const row of rows) printRow(row);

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

function summarise(round, runs, results) {
  const get = (skill) => Array.from({ length: runs }, (_, i) => results.get(`${round.round}|${skill}|${i}`));
  // Target Time from the Good Simulated Player's clears (the run is the same with or without a time limit).
  const good = get('good');
  const goodClears = good.filter((r) => r.outcome === 'cleared').map((r) => r.time);
  const medianGood = quantile(goodClears, 0.5);
  const targetTime = medianGood == null ? null : medianGood * TARGET_TIME_CALIBRATION;
  const limit = round.timeLimitFactor && targetTime ? round.timeLimitFactor * targetTime : null;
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
      clearRate: times.length / runs,
      p25: quantile(times, 0.25),
      median: quantile(times, 0.5),
      p75: quantile(times, 0.75),
      fails,
      bounces: mean(rs.map((r) => r.bounces)),
      bitten: mean(rs.map((r) => r.bitten)),
    };
  }
  const all = SKILLS.flatMap(get);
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
  L.push('## What stands out');
  L.push('');
  for (const line of standouts(rows)) L.push(`- ${line}`);
  L.push('');
  return L.join('\n');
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
