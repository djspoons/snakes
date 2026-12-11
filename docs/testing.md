# Test criteria

How to judge whether a test is worth keeping, whatever change brought it in. Use these criteria to manage
the tests we have and to write new ones: a new test passes the same checklist. Which checks a change
needs is in [`process.md`](process.md), step 2.

## Terms

**Test interface**:
How a test supplies inputs and observes outcomes. A good one is:
- **Stable**: something besides the code depends on it not changing: the kids' iPads (what they store, the
  versions they have), the spec, or the Player's experience. A function that only other code calls has no
  such anchor, so it changes whenever a refactor wants it to.
- **Readable**: a person can see what the inputs and expected outcomes mean, in a few lines.
- **Observable**: close to what the Player sees and feels.

Snakes' interfaces, most stable first:
1. **What reaches beyond the code:** the stored Best Score (`snakes.bestScore`, format 1); the published
   layout (`game/v<N>/`, `latest.json`, and a Preview Build's `preview/pr<N>/`) and what the launcher opens,
   online and offline; the caches the launcher reads (`snakes-game-v<N>`, fully downloaded once it holds
   `v<N>/.complete`), which never change because the launcher never does; the URL testing aids.
2. **What the Player sees, through the headless logic:**
   - A Round, run from a seed with `createWorld`, `start` and `step`, with the Player's control
     (`{ angle, boost }`) as input. It is observed through where each Snake is and where it heads, its
     Length, whether it is alive, the Food and Remains pieces (where they are, what they're worth, which
     kind), and the world's events (`bite`, `bounce`, `death`, `eat`), which are what the renderer draws.
   - A Game (`createGame`, `nextRound`, `finishRound`), observed through its Round, its Score and whether
     it is over.
   - The Round settings `roundSettings` gives.
   - The game page in Chromium, observed through the state it reports (`window.__game.state`), what's on
     screen and what's stored.
3. **The spec's formulas as functions** (`radiusFor`, `turnRateFor`, `arenaRadius`, `canBite`,
   `roundPoints`, `targetTimeFor`), and the named constants.
4. **Internals:** a Bot's brain (`nextThink`, `want`, `p`), a Snake's trail and `immune` map, the spatial
   grids, and anything else `window.__game` exposes.

Prefer the most stable interface that can observe the behaviour.

**Implementation-coupled test**:
A test that fails when the code is rewritten without changing its behaviour, or that would still pass if
the behaviour it names broke. The common case is a test that **mirrors the code**: its expected outcome
was written by reading the implementation, not from a statement of behaviour (the spec, `CONTEXT.md`, an
issue's decision, what the Player would expect). The test for it: could you write the expected outcome
without reading the code under test?

**Named constant**:
A tuned value, defined once in the source (`src/logic/rules.js`, `bots.js`, `rounds.js`, `game.js`) and
named in the spec. A test uses it by name and checks the relationship the spec states: "moves `SPEED`
units/s, `SPEED` × `BOOST_MULT` with Boost", not "moves 150 units/s". A test that restates a value
(`assert.equal(GRACE, 3)`) copies its expected outcome from the code. It mirrors the code, and it fails
whenever a number is retuned.

**Scenario**:
The world a test sets up. Place what the behaviour needs with the helpers in `test/helpers.js` (`scene`,
`place`, `placeAlong`), and drive Bots with `fixedBrain`, so the outcome follows from the rule alone. A
test whose outcome depends on where its seed happened to put Bots and Food fails Survives: a change to
spawning, to the Bots or to the order of random draws changes that Arena without changing the rule.

**Test utility**:
Code that only translates between a notation and the subject's inputs or outputs: `table` (the Round
table as JSON), `run`, `events`, `remains`, `trailPoints`. Any test may use one. Set-up that has to know a
Snake's internals (`place` sets its trail, `immune` and `boostArmed`) lives in `test/helpers.js`, so a
change to the internals is one edit there. Put new set-up there too, not in a test.

**Behavioural dependency**:
Code that contributes behaviour the test's outcome depends on: the Round table and the Bots' brains. A
rule test (movement, Boost, the wall, collisions, Food and Remains) replaces them with stand-ins:
`handRound` for the Round and `fixedBrain` for each Bot. It never uses the real table or real Bots,
because retuning a Round or a Bot changes those outcomes without changing any rule. Bot tests use the real
brains in a hand Round.

**Whole-Round test**:
Plays real Rounds from the table with real Bots, for seconds or minutes: no pass-through over Rounds 1–12,
determinism, replacement in played Rounds, where Bots appear. It checks a property that holds at every
step and in any Arena, over several Rounds or seeds, so it stays green through retuning. Whole-Round
tests are slow: keep them few, and test anything a scenario can show with a scenario.

**Page check**:
What only the game page decides (turning touches into steering, pausing and resuming, when a Best Score
is saved, the testing aids) is tested in `scripts/game-check.mjs`, which drives Chromium. Touches, clicks,
key presses and viewport changes go in. Outcomes are judged through stable outputs: the state the page
reports, what's on screen, what's stored, and what the Player would see of the world (which way the Snake
heads).
- **Set-up may reach in.** A check may set things up through `window.__game` when playing there would be
  slow, such as setting the Length to the Goal Length to clear a Round, or marking the Snake dead. It never
  judges an outcome by internals.
- **Wait for a state, never for a time.** The game's clock advances at most `MAX_FRAME` per frame, so on a
  slow runner everything that takes game time takes longer ([#48](https://github.com/djspoons/snakes/pull/48)).
  Wait with `waitFor`, giving a timeout long enough for the game time it covers. A fixed sleep is only for
  giving something that must not happen the chance to, before checking that it didn't.

**Offline check**:
The update path, tested end to end in `scripts/offline-check.mjs` on a copy of the `gh-pages` layout: what
the launcher opens, online and offline, after updates, rollbacks and failed downloads. `--stub` swaps the
game page for a stand-in that runs only `versions.js`.

**Manual check**:
What only a real iPad shows: Safari's gestures and safe areas, the Home Screen app, Airplane Mode, the frame
rate, how it feels. An agent can't observe these, and Chromium isn't Safari: `npm run screens` is for
layout only. When a change touches one of them, say so when presenting it, and ask the owner to check on
the iPad. [`manual-testing.md`](manual-testing.md) says where to try it and with which testing aids.

**Content check**:
A test that confirms content is valid: for example, that `rounds.json` has Rounds 1–10, each with every
field and a Target Time. It fails only when the content is wrong. It checks shape, not values: a test
that compares the rows with a copy of them is restating, not checking.

**Canary**:
A test built to fail on any change in some output, such as a fingerprint of the Round simulation's
results. Its comment says what the failure means and what to do when it fires.

**Tool**:
A script that reports rather than passes or fails: `npm run round-sim`, `scripts/diff-check.mjs`,
`npm run screens`, `scripts/icons.mjs`. Its header comment says how and when to run it.

The checklist below applies to every test except content checks, canaries and tools, which follow their
own rules above.

## Checklist

**Dealbreakers.** A test that fails either is rewritten or proposed for deletion.
- **Detects**: it fails when the behaviour its name describes breaks.
- **Survives**: it passes through any rewrite that keeps that behaviour, including retuning a named
  constant.

**Tie-breakers**, for choosing among tests that pass both:
- **Unique**: no other test checks the same behaviour, at any level: logic tests, whole-Round tests, page
  checks, the offline check. Between overlapping tests, keep the one on the more stable interface. A page
  check doesn't recheck what a logic test can observe.
- **Legible**: its name states one behaviour and the spec section it comes from ("(spec 4.6)"), and its
  body checks exactly that.
- **Cheap**: fast, with little set-up. A logic test takes milliseconds; whole-Round tests and browser
  checks take seconds or minutes.

**Reason to keep:**
- **Pins a decision**: it encodes a rule from the spec or an issue's decision ("failing a Special Round
  never ends the Game"). Delete it only together with a change to that rule.

**Numbers.** Compare exactly where the spec states an exact relationship: counts, whole-number worths,
which Snake Bites, a Score. For a measured outcome (where a head ends up, how far a Snake moved in a
second), use a tolerance derived from the rules and explained in the test, such as one step's movement,
`SPEED` × `SIM_DT`. Never use a tolerance fitted to today's output.

## Actions

- **Keep.**
- **Rewrite** onto a more stable interface, onto named constants, or to check observable state instead of
  mirroring the code.
- **Move** between logic tests, whole-Round tests and browser checks, to match what the behaviour needs.
- **Merge.** Tests that check one rule against different inputs become one test that loops over named
  cases, so a failure names its case (as `for (const [AL, BL] of …)` does in `test/collisions.test.js`).
  Separate tests sharing a helper are fine when cases need different set-up.
- **Delete**, naming the test that still covers the behaviour, or showing where the behaviour was removed.
- **Propose deletion** of a test that fails the checklist, even when no other test covers its behaviour.
  The owner approves each one.

Every rewrite, merge and deletion is backed by a **break-it check**: temporarily break the behaviour,
confirm the new or named test fails, then revert. For a named constant, break its use (drop it from the
code that applies it), not its value. Record the break and the failing test in the commit message.

## A pass

1. Pick one test file, or one browser check. For each test, find the tests elsewhere that check the same
   behaviour (the other test files, the whole-Round tests, the browser checks), since Unique is judged
   across them.
2. Write a **verdict table**: every test in the file, its action, and the checklist reason. A merge names
   the tests it absorbs; a deletion names its replacement.
3. Make every change except the proposed deletions, each with its break-it check. Then run the checks
   [`process.md`](process.md) step 2 lists for what you touched.
4. Open the pull request with the verdict table, and list the proposed deletions with their reasons, for
   the owner to approve.

One pass, one pull request.

## Worked examples

**Restating values → rewrite onto named constants.** "the tuned numbers match the spec tables"
(`test/rules.test.js`) asserts the value of each of 30 constants. Each expected value is a copy of the
source, so the test fails Survives on every retune, and it fails Detects for a misuse: if `world.js`
stopped applying `GRACE`, the test would stay green. Delete it constant by constant, naming for each the
behaviour test whose break-it check fails when that constant's use is dropped. Where no test covers a use
yet, write one first.

**A number in a name → rewrite.** "a Good Bot doesn't attack in the first 3 s, and does after"
(`test/bots.test.js`) states `GRACE`'s value in its name and checks at 2.9 s and 3.05 s. Retuning `GRACE`
breaks it although the rule holds. Rewrite the name as "during the start grace" and the times as `GRACE`
minus and plus a step or two.

**A test of its own table → rewrite.** "higher skill reacts faster, aims better, blunders less and looks
further" (`test/bots.test.js`) compares the rows of a table written in the test and never calls the code.
Giving Passive the Good level's reaction time and aim in `PROFILES` leaves it green, so it fails Detects. The ordering is a rule
(spec 5), so rewrite it to read each level's profile from `makeBrain` and compare those.

**Content check posing as behaviour → split.** "Round N is the spec's row" (`test/rounds.test.js`)
compares each table row, Target Times included, with a copy written in the test. Every `npm run
round-sim` rewrites the Target Times and breaks it, so it fails Survives. The content part ("rounds.json
loads with Rounds 1–10 and every field a row needs") stays a content check. The behaviour, that the table
rows are what play gets, already has its own test: "roundSettings for Rounds 1–10 is the table row as
written". Delete the copy, naming that test.
