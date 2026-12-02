// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Checks that the game's logic plays exactly like the tuned prototype (research/prototypes/drag-steering at the
// commit the Target Times were measured on): same seed, same Round, same Simulated Player → the same result,
// step for step. Where the game deliberately departs from the prototype, it plays the prototype's rule here
// (createWorld's asPrototype), so the rest is still checked. Run: node scripts/diff-check.mjs [rounds] [seeds]
// Development aid only; the prototype isn't part of the game.

import { readFileSync } from 'node:fs';
import * as proto from '../research/prototypes/drag-steering/src/rounds.js';
import { runRound, roundSettings } from '../src/logic/rounds.js';

const table = JSON.parse(readFileSync(new URL('../docs/spec/rounds.json', import.meta.url)));

// The prototype predates the renames Par Time → Target Time (parTime → targetTime, timeLimitPar →
// timeLimitFactor): give it the table in its own field names, and read its settings back in ours.
const OLD = { targetTime: 'parTime', timeLimitFactor: 'timeLimitPar', formulaTargetTimes: 'formulaParTimes' };
const NEW = Object.fromEntries(Object.entries(OLD).map(([k, v]) => [v, k]));
const rename = (o, names) => Object.fromEntries(Object.entries(o).map(([k, v]) => [names[k] ?? k, v]));
const protoTable = { ...rename(table, OLD), rounds: table.rounds.map((r) => rename(r, OLD)) };
const maxRound = Number(process.argv[2] ?? 16);
const seeds = Number(process.argv[3] ?? 3);
let bad = 0;
let runs = 0;
for (let n = 1; n <= maxRound; n++) {
  const mine = roundSettings(table, n);
  const theirsOld = proto.roundSettings(protoTable, n);
  const theirs = rename(theirsOld, NEW);
  if (JSON.stringify({ ...mine, fromFormula: 0 }) !== JSON.stringify({ ...theirs, fromFormula: 0 })) {
    console.log(`Round ${n}: settings differ`, mine, theirs);
    bad++;
  }
  for (const skill of ['easy', 'medium', 'good']) {
    for (let i = 0; i < seeds; i++) {
      const seed = (n * 100003 + (i + 1) * 7919 + 12345) >>> 0;
      const a = runRound(mine, skill, seed, 120, { asPrototype: true });
      const b = proto.runRound(theirsOld, skill, seed, 120);
      runs++;
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        bad++;
        console.log(`Round ${n} ${skill} seed ${seed}: differs\n game:      ${JSON.stringify(a)}\n prototype: ${JSON.stringify(b)}`);
      }
    }
  }
  process.stdout.write(`Round ${n} done\n`);
}
console.log(bad ? `${bad} differences in ${runs} runs` : `all ${runs} runs identical`);
process.exit(bad ? 1 : 0);
