# PROTOTYPE: the Round loop (throwaway)

**Question** ([Round loop prototype](https://github.com/djspoons/snakes/issues/21)): does a whole Game feel fun and readable? This is the build for [Playtest round 2](https://github.com/djspoons/snakes/issues/22). It runs from Round 1 to the end screen and Play again, with Score, Best Score, Special Rounds, time limits and every screen.

**Play it:** https://djspoons.github.io/snakes/round-loop/ (iPad Safari; a laptop browser works too). Add that page to the Home Screen. It's a launcher that never changes and always opens the newest version.

This is throwaway code. What carries over is the decisions it tests, and the shape: the game logic is the drag-steering prototype's headless `sim.js`, `bots.js` and Round table, shared with the Round simulation, so Par Times and play use exactly the same rules.

## What's in it

- **Rules:** the settings the kids approved in [Playtest round 1: feel](https://github.com/djspoons/snakes/issues/11):
  - absolute steering at 4 rad/s;
  - second-finger Boost on the Boost budget;
  - size decides with margin 0, and bounce;
  - Length numbers on.
- **Rounds** ([A game from start to death](https://github.com/djspoons/snakes/issues/7), [What makes it progressively harder](https://github.com/djspoons/snakes/issues/8)):
  - The Round table is [`../drag-steering/src/rounds.json`](../drag-steering/src/rounds.json). Rounds 11 and up come from the formula in `rounds.js`.
  - A Special Round comes every 4th Round: Swarm, Feast, Giant.
  - Time limits start at Round 9.
  - Par Times come from the [Round simulation](../drag-steering/README.md#rounds-and-the-round-simulation). A Round past what the simulation ran gets an estimate from its aimed clear time.
  - Bots are all four skill levels from [How Bots behave at each skill level](https://github.com/djspoons/snakes/issues/15), with the Bot Length limit from [Bots outgrow the Round mix](https://github.com/djspoons/snakes/issues/17).
- **Score:** each clear scores 100, plus a speed bonus of up to 50 that shrinks to 0 at Par Time. A failed Round scores nothing. Failing a regular Round ends the Game; failing a Special Round doesn't.
  - The Best Score is kept on the iPad under `round-loop.bestScore` as `{format: 1, score, round}`, and the log under `round-loop.playtestLog`. The keys are the prototype's own, prefixed with its name, so playtest scores won't carry into the real game.
  - The Best Score is saved at every clear that beats it, and again at the end.
- **Screens** ([Wordless Round screens](https://github.com/djspoons/snakes/issues/19), [Portrait vs landscape](https://github.com/djspoons/snakes/issues/20)). Playtesting relaxed "wordless": the main things to touch and read need clear symbols or hints (colour and so on), and screens use symbols and words together where they can.
  - **Top strip:** "Round" and its number, plus the kind's symbol in a Special Round as a hint that it's different. Playtest feedback added the word: the bare number was unclear among the others. Then the progress bar toward a flag with the Goal Length. In timed Rounds, a draining clock pie that turns orange to red and pulses in the last 10 s. Last, a ⏸ button, before the first touch and while playing.
  - **Round start:** a big Round number (or the kind's symbol, over the tinted Arena) and a pulsing ring around the waiting head. In a Game's first Round, a drawn hand drags away from the head. Only a new touch starts the Round.
  - **Clear celebration:** about 5 s, a card built one line at a time. Sparkles burst off the Snake, then the card shows:
    1. "Round cleared!" (or "Feast cleared!") +100;
    2. "Speed bonus" with "Your time: 17 seconds" and "Target time: 19 seconds", and its points (+0 when slower). The kids don't know the word "par", so the screen says "target time" for Par Time;
    3. "Round N" with the sum;
    4. those points flying into ★ Score, which counts up.

    Then the next Arena fades in. Playtest feedback asked for this: the first version (about 2 s, symbols and two stars) was too fast to follow.
  - **A failed Special Round:** about 5 s, a card like the clear card, one line at a time: "Feast not cleared" with "Time ran out" or "A bigger Snake got you", "Round 8" +0, then "Special Rounds don't end the Game: on to Round 9!" Playtest feedback asked for words and more time; the first version was a 1.6 s symbol and "0".
  - **Paused:** the ⏸ button, leaving the app, or turning the iPad dims the Arena and shows ⏸ "Paused" with two buttons:
    - ▶ Keep playing. A new touch anywhere on the Arena also keeps playing.
    - ↻ Start over begins a new Game from Round 1. It needs a second tap within 3 s ("Tap again to start over"), so a stray tap can't throw a Game away. The playtest log records the Round as left unfinished.
  - **End screen:**
    - the Round reached;
    - the failed Round's progress bar, with a clock after a time out;
    - the Score;
    - the Best Score with its Round;
    - ↻ Play again, after 1 s.

    A new Best flies up into the crown.
  - **Layout:** both orientations use the same centred layout, inside Safari's safe area. Zoom is set by the screen's shorter side, which always shows 820 points of Arena.
- **Versions** ([Getting new versions onto the iPad without the 10-minute wait](https://github.com/djspoons/snakes/issues/18), the prototype half, with no service worker):
  - `round-loop/` is a launcher that reads `latest.json` with `no-store` and opens `round-loop/v<N>/`. Version folders never change.
  - The version number sits small in the bottom-left corner. When the end screen finds a newer version published, it shows `v1 •`, and Play again switches to it.
  - Offline, nothing loads, and that's accepted.

## For grown-ups

- **Playtest log:** press and hold the version number in the bottom-left corner for a second (or press **L** on a laptop). It lists every Game played on this iPad, newest first:
  - how far it got and its Score;
  - each Round's result, with its time against Par Time and its time limit;
  - how the Snake died, and how often it was Bitten;
  - pauses (the ⏸ button or leaving the app), and turns of the iPad;
  - the frame rate: the average and the slowest second.

  **Copy** puts the log on the clipboard to paste into [Playtest round 2](https://github.com/djspoons/snakes/issues/22). The panel can also clear the log or reset the Best Score.
- **Page address switches.** The launcher passes them on, so `…/round-loop/?par=1.5` works.

  | Switch | What it does |
  |---|---|
  | `par=1.5` | Par Time calibration factor (1.0 until playtests set it): Par Times, and the time limits that follow from them, are multiplied by it |
  | `fps=1` | shows the frame rate and per-frame cost under the top strip |
  | `round=7` | testing: start the Game at Round 7 |
  | `bot=good` | testing: a Par Bot (`easy`, `medium` or `good`) plays the Player's Snake |
  | `fast=4` | testing: run game time 4× as fast |

  The testing switches never save a Best Score.
- **Turning the iPad pauses the Round.** If tilting keeps pausing it, turn on Rotation Lock in Control Center.

## Run locally

```bash
npm install
npm run dev               # http://localhost:8081
npm run game-check        # whole Games played headless by Easy, Medium and Good Par Bots (a few minutes)
npm run build -- 2        # dist/ for version 2: the launcher, latest.json and v2/
```

To publish version N, build it, then copy `dist/` over `round-loop/` on the `gh-pages` branch. Copying adds `v<N>/` and updates `latest.json`; the older version folders stay.
