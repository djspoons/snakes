// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Replays a crossing the recorder caught in Diagnostics mode (issue 200): the file Share crossing makes, or the text
// it copied. Plays the Round again with the same seed and the Player's controls, says whether and where it strayed
// from the iPad's Round, and prints each catch, the iPad's and the replay's, with both Snakes at that step.
//   node scripts/replay-crossing.mjs snakes-crossing-round-9-123456.json
// Replay the version the record names (its `version`): a Round played by other rules plays differently.
import { readFileSync } from 'node:fs';
import { replay } from '../src/logic/crossings.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/replay-crossing.mjs <record file>');
  process.exit(1);
}
const rec = JSON.parse(readFileSync(file, 'utf8'));

const r = (v) => (typeof v === 'number' ? +v.toFixed(2) : v);
function describe(c) {
  const s = (x) => `#${x.id}${x.isPlayer ? ' (Player)' : ` (${x.skill})`} L ${r(x.L)} r ${r(x.r)} at (${r(x.x)}, ${r(x.y)}) from (${r(x.px)}, ${r(x.py)})${x.boosting ? ' Boosting' : ''}`;
  return [
    `  step ${c.step} (t ${r(c.t)} s): ${c.kind}, the head crossed between trail points ${c.at} and ${c.at + 1}`,
    `    head ${s(c.head)}, before the step at (${r(c.headBefore.x)}, ${r(c.headBefore.y)}) L ${r(c.headBefore.L)}`,
    `    body ${s(c.body)}, L before the step ${r(c.bodyLengthBefore)}`,
    `    head's immunity: ${c.head.immune.map((m) => `#${m.id} ${r(m.left)} s left at (${r(m.x)}, ${r(m.y)})`).join(', ') || 'none'}`,
    `    events this step: ${c.events.map((e) => `${e.type} ${e.snake ?? ''}${e.by ? ` by ${e.by}` : ''}`).join(', ') || 'none'}`,
  ].join('\n');
}

console.log(`Round ${rec.round}, seed ${rec.seed}, version ${rec.version}${rec.sim ? `, Simulated Player ${rec.sim}` : ''}: ${rec.steps} steps`);
console.log(`On the iPad, ${rec.catches.length} caught:`);
for (const c of rec.catches) console.log(describe(c));
const out = replay(rec);
console.log(out.strayed === null ? 'The replay kept to the iPad\'s Round.' : `The replay strayed from the iPad's Round by step ${out.strayed}.`);
console.log(`In the replay, ${out.catches.length} caught:`);
for (const c of out.catches) console.log(describe(c));
