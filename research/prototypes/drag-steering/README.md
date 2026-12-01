# PROTOTYPE: drag steering and feel (throwaway)

**Question** ([Drag steering and feel](https://github.com/djspoons/snakes/issues/10)): how should drag steering feel on an iPad? This prototype compares the two steering styles and three Boost gestures. It has both body-hit rules and a worst-case load switch, and enough eating and dying to judge feel.

**Play it:** https://djspoons.github.io/snakes/drag-steering/ (iPad Safari; a laptop browser works too).

This is throwaway code. Nothing here is meant to be promoted to the real game. What carries over is the decisions it settles, plus the shape of the logic: game logic in `src/sim.js` and `src/bots.js` knows nothing about PixiJS or the DOM, and runs headless from a seed (`npm run sim`).

## Using it

- Touch anywhere to start: the Arena waits for the first touch.
- **Grown-ups' panel:** press and hold the ⚙︎ at the top for about half a second (or press **S** on a laptop). Everything switches live. Every setting is kept in the page address, so copying the link keeps the setup.
- The small label at the top shows the current setup, e.g. `ABS · 2-FINGER · SIZE DECIDES`.

### Switches

| Panel | URL | Options |
|---|---|---|
| Steering | `steer` | `absolute` (default, chosen): the head turns toward the finger · `relative`: a joystick from where the finger first touched; the joystick's centre trails the finger, so the finger never has to travel far |
| Boost gesture | `boost` | `finger2` (default, chosen): hold a second finger anywhere · `ring`: push past the joystick's outer ring (relative only) · `doubletap`: double-tap and hold to steer while Boosting. Laptop: hold Space or Shift |
| Body hit | `rule` | `hitter`: the Snake whose head hits dies · `size` (default, chosen): a longer hitter Bites through; a hitter that is shorter or exactly as long bounces off |
| Worst case | `worst=1` | 30 Bots at maximum Length and full Food, for the smoothness check (try it in Low Power Mode too) |
| Length numbers | `lenLabels=0` | turns off the Length number shown above every Snake's head (on by default, so size decides can be read at a glance) |
| Bite colours | `biteColors=1` | colours those numbers: green for a Snake the Player could Bite, red for one that could Bite the Player, white otherwise. The Player's own number is yellow |
| Frame rate | `fps=1` | shows fps in the top strip |

### Numbers to tune (sliders; URL key in brackets)

Speed (`speed`), turn rate for a small Snake (`turn`), turn slow-down at full size (`falloff`, ~2–3× to start) and the Length that counts as full size (`fullLength`); size-decides margin (`sizeMargin`, 0% by default: any longer hitter Bites); collision margin (`hitMargin`: the hit area is this much smaller than what's drawn); Boost speed (`boostMult`), the Boost budget (`boostMax`, seconds of Boost stored, 1 s) and how long it takes to recharge 1 s of Boost (`boostRecharge`, 5 s); joystick ring radius (`ring`); zoom; Start Length, Bot count and Food amount (these three start a new Arena).

The panel's **What happened so far** section counts time spent steering, the share of that time with the finger near a screen edge, and Boosts, for each steering style. It also lists deaths by cause, frame rate, and the per-frame cost of game logic and of drawing.

### Boost budget

Boost costs no Length. It runs on a budget of Boost time, like a leaky bucket. Boosting drains the budget; when you aren't Boosting it refills, 1 s of Boost every 5 s, up to 1 s stored. If you run it dry, Boost stops and waits for you to lift the second finger before it starts again. While the budget isn't full, an arc around the Player's head shows how much is left: orange while Boosting, grey while it waits for the finger to lift. Bots follow the same rule.

## Rounds and the Round simulation

For [Round simulation for Par Time and the ramp report](https://github.com/djspoons/snakes/issues/16). This prototype's free play doesn't use Rounds. The headless simulation does, and so does the [Round loop prototype](../round-loop/), which plays this Round table with this logic.

- **Round table:** `src/rounds.json` holds Rounds 1–10 by hand: kind (regular, or Special: Swarm, Feast, Giant), Start Length, Goal Length, Bot mix (count, skill and Length range per group), Food amount, time limit as a multiple of Par Time (`timeLimitPar`, `null` = untimed), the clear time the draft aims for (`aimSeconds`) and `parTime`, which the simulation writes (`formulaParTimes` holds the same for the formula Rounds it ran). Every number is a first draft to tune. `src/rounds.js` adds a small formula for Rounds 11 and up, `parTimeFor()` (the simulated Par Time, or an estimate for a Round the simulation never ran), and `runRound()`, one headless Round played by a Par Bot.
- **Round worlds:** `createWorld(cfg, seed, round)` builds the Arena, Bot mix, Food and Start Length from a Round. The Arena is sized for the Round's Bot density (`density`, Bots per million square units: 1.4 in Rounds 1–9, 0.7 from Round 10, 7 in Swarm (with 0.35× Food), 5 in Giant (with no Food at all, so its Bots are 20–35 long and their Remains are the only way to grow)), down to a minimum radius of 1350, and Food scales with the Arena's area; without `round` it's the free-play world as before. A Round starts at once in simulation (with the 3 s no-attack grace). Dead Bots are replaced after 2 s by a small Bot of the same skill, far from the Player. Bots grow toward the **Bot Length limit**, 90% of the Goal Length, with diminishing returns, and stop going after Food from 95% of it ([Bots outgrow the Round mix](https://github.com/djspoons/snakes/issues/17)); free play has no limit. Round worlds also drop free play's Length guard at twice full size, since Goal Lengths keep rising past it.
- **Medium and Good Bots and the Par Bot** (`src/bots.js`): Medium picks the richest patch nearby, keeps clear of longer Snakes where they are now (Boosting away from a threat), and attacks only opportunistically: a Bite on a clearly shorter Snake whose body lies across its path just ahead, without Boost. Good adds deliberate attacks with Boost (lining up a Bite near a shorter Snake's head), keeping clear of where longer Snakes' heads are heading, and racing to fresh Remains. A Par Bot is a Bot brain at a chosen skill steering the Player's Snake through the same controls; it never hunts and always heads for the Goal Length, Boosting when lined up on Food.
- **Run it:**

  ```bash
  npm run round-sim                     # Easy, Medium and Good Par Bots, 100 seeds each, Rounds 1-16 (~10 min on 4 cores)
  npm run round-sim -- --runs 20        # quick check
  npm run round-sim -- --rounds 9-10 --runs 20 --no-write   # some Rounds, without writing anything
  ```

  It runs in parallel worker threads and is repeatable: the same seeds give the same numbers. Par Time = median clear time of the Good Par Bot × a calibration factor (`PAR_TIME_CALIBRATION` in `src/rounds.js`, 1.0 until playtests calibrate it). It writes `parTime` into `src/rounds.json` and a report to `research/reports/round-sim-<date>.md` at the repository root (a second run on the same day adds `-2`, `-3`…): clear rate and clear times per Par Bot skill, Par Time, Bot Lengths at the end vs the Player's, whether any Bot is over the Goal or longer than the Player when the Player clears, causes of failure, bounces and Bites.

## What's rough on purpose

- **Bots** follow [How Bots behave at each skill level](https://github.com/djspoons/snakes/issues/15). Free play mixes Passive, Easy and Medium; Good appears only in Rounds. They use the Player's exact controls, with reaction time, aim error and blunders. Medium and Good attack only after the 3 s start grace.
- **No Rounds in free play**, Goal Length, Score or Special Rounds: those are in the [Round loop prototype](../round-loop/). The top strip shows Length only. Dying shows a result card with the Length reached, and Play again unlocks after 1 s.
- Length stops growing at twice "full size". This keeps the worst case bounded; it is not a rule.
- Look is placeholder: no theme, original shapes and colours.

## Run locally

```bash
npm install
npm run dev     # http://localhost:8080
npm run build   # dist/ is what gets published to gh-pages/drag-steering/
npm run sim     # headless logic check: 2 minutes of play per setup, from a seed
npm run round-sim   # Round simulation: Par Times and the ramp report (see above)
```
