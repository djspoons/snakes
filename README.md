# Snakes

An arena-snake game for kids on an iPad, played in Safari or from the Home Screen, online or offline.
Grow your Snake to the Round's Goal Length before time runs out, without running into the Bots.

Play it at **https://djspoons.github.io/snakes/game/**.

What the game does is set by the spec, [`docs/spec/v1.md`](docs/spec/v1.md), with the Round table in
[`docs/spec/rounds.json`](docs/spec/rounds.json). Words like Round, Bite and Target Time mean what
[`CONTEXT.md`](CONTEXT.md) says.

## Layout

```
src/        game code                                GPL-3.0-or-later
  logic/      the rules, headless (no DOM, runs in Node)
  app/        the page: PixiJS drawing, screens, input, updates
  index.html  the game page, one per version
  launcher/   what sits at game/: launcher page, service worker, manifest (where the browser installs from one)
  vendor/     bundled third-party code: count.js     ISC
test/       node --test tests (logic, input)          GPL-3.0-or-later
scripts/    build, dev server, Round simulation, checks
assets/     art: the app icons                       CC-BY-SA-4.0
docs/       the spec, design rules, the process       CC-BY-SA-4.0 (prose)
research/   surveys, simulation reports, prototypes  CC-BY-SA-4.0 (prose), GPL-3.0-or-later (code)
LICENSES/   full license texts
REUSE.toml  which license applies to which path
```

In `src/logic/`, `rules.js` holds every tuned number; `world.js` is one Round's simulation; `bots.js` the
Bots and the Simulated Player; `rounds.js` the Round table, the formula and Target Time; `game.js` a Game,
its Score and its Lives; `best.js` the Best Score; `charms.js` Charms: the Charm link's code, receiving and what's
kept; `settings.js` what's kept from the settings card. In `src/app/`, `main.js` runs a Game; `render.js` draws with
PixiJS; `mesh3d.js` draws every Snake as the 3D model, in its Skin (spec 8.2); `skins.js` works out a Skin's colors and stripe map, and `skin-folders.js` folds in each Skin's folder
from `skins/<name>/` (`skin.json`, `body.png`, `head.png`) and loads its pictures; `slither.js` places a Snake's body where it's drawn (the Slither); `screens.js` is the DOM over the
canvas (top strip, cards, pause, end screen); `input.js` turns fingers into steering and Boost; `versions.js`
talks to the service worker; `steer-demo.js` draws the settings card's pictures; `diagnostics.js` is Diagnostics mode, and `startup.js` its start-up times; `counts.js`
sends the Counts to GoatCounter (spec section 16); `install.js` picks the title screen's install steps for the browser
(spec section 8.10); `changes.js` holds the About card's What's new lines, newest first (spec section 8.10); `egg.js`
draws the snake egg Charm (spec section 8.11) from `egg-paths.js`, traced from a drawing. `src/launcher/` holds what's
published beside the version folders: the launcher, the service worker, the manifest, and the Charm page `charm/egg/`.

## Working on it

Needs Node 22.

```bash
npm ci
```

The scripts that drive a browser (`npm run screens`, `offline-check.mjs`, `game-check.mjs`, `icons.mjs`) use Playwright's Chromium.
Download it once with:

```bash
npx playwright install chromium
```

```bash
npm run dev
```

serves the game page at http://localhost:8082 (version `dev`, no service worker).

```bash
npm test
```

runs the logic tests.

**Testing aids** (spec section 14): `?round=N` starts at Round N, with the Lives a Game would have earned by then, and `?sim=easy|medium|good|expert` lets a
Simulated Player play. Either skips the title screen. A Game started either way never saves a Best Score,
and Exit on its end screen starts it the same way. `?screen=<name>` holds one screen, `?as=app` makes a tab act as the Home
Screen app, and `?best=N` takes N as the Best on the title screen. `?skinall=1`, with `?skin=`, puts that Skin on every Snake, for the frame rate. [`docs/manual-testing.md`](docs/manual-testing.md) says when to use which, on a Preview Build or the
published game.

**Crossings caught on the iPad** (spec section 14, Diagnostics mode): `node scripts/replay-crossing.mjs <file>` replays a
record from Share crossing and prints each head that crossed a body without a Bite.

**Charm links by hand** (spec section 8.11): `node scripts/charm-link.mjs ff5d8f` prints a Charm link for an egg of that
color with a fresh tag; `--preview <N>` points it at pull request N's Preview Build, which receives eggs but keeps none, and
`--as-app` adds `?as=app`, so a tab acts as the Home Screen app (spec section 14).

**Diagnostics mode** (spec section 14): a triple tap on the Round badge in the top strip, or on "Snakes" on the
title screen, shows the frame rate at the left, e.g. `60 fps now · 57 lowest this Round`. On the title screen,
while the game waits for the first touch, and while it is paused, this launch's start-up times show at the right,
step by step from the launcher to the first frame. The iPad keeps it on until another triple tap; the Home Screen
app keeps its own setting. Use it for the 60 fps check on a real iPad, with Low Power Mode off (it holds Safari at
30 fps), and to see where a slow cold start goes.

**Checking every screen** without playing to it: `?screen=<name>` opens the game straight into one screen
(the title screen, Round starts, playing, pause, the cleared and Special Round cards, the "life lost" card, end screens) and holds it there. A picker in
the bottom right steps through them all (◀ ▶, or pick from the list), so on an iPad open
`?screen=start-round-1` and tap ▶. The screens are listed in `src/app/screenshow.js`. To reach `npm run dev`
from an iPad on the same Wi-Fi, use the computer's address, e.g. `http://192.168.1.20:8082/?screen=start-round-1`.

```bash
npm run screens
```

screenshots every screen on the two devices the game is mostly played on, an iPad Air (5th gen) and a Pixel 10 Pro,
in both orientations, in Chromium, and writes a contact sheet to `screens/index.html` (`--only <names>`, `--devices
air,pixel`, `--scale 2`, `--no-insets`). Each shot is a PNG, with a WebP of it beside it for the Preview Build's
screens. It runs each screen on a fake clock, so it takes the same pictures every time. Chromium isn't Safari, so it's
for layout; check anything close on a real iPad or phone.

**After changing a Skin,** or what its colors and pictures have to match (the floors, the Snake colors, the collar), run
the Skin checker:

```bash
npm run skin-check
```

It checks every Skin in `skins/` against rules 10 to 14 (spec section 12) in a second or two, prints what fails and how to
fix it, and writes a report with the faults marked to `skin-check-report/report.html`. CI runs it on every pull request and
keeps the report when it fails. A new Part's colors go in `SHOWS` in `scripts/skin-check/check.js`; where Parts meet is in
`scripts/seam-list.json`.

**Skins traced from a drawing** (`docs/california-guidelines.md`): `scripts/skin-trace/<id>/` holds the owner's drawing
and the Python that makes that Skin's `body.png` and `head.png` from it, for the Mountain Kingsnake (`mtn`) and the Frisco
Garter (`frisco`). It needs Pillow, numpy, scipy and opencv-python-headless (`pip install`); the usage is at the top of
each `make.py`. Its `sheet.py` makes the side-by-side sheet for a round from the Skin's two screens
(`npm run screens -- --only playing-<id>,playing-<id>-eating --devices air --scale 3`).

**After changing rules, Bots, the Round table or the Score,** rerun the Round simulation so Target Times stay true
and the report shows the points per Round:

```bash
npm run round-sim
```

It writes `targetTime` into `docs/spec/rounds.json` and a report into `research/reports/` (`--runs 20`
for a quick look, `--no-write` to leave both alone). It runs one worker thread per core (`--workers N` to
use fewer); the results don't depend on how many.

`node scripts/diff-check.mjs` compares the logic with the playtested prototype's, Round by Round. The
game has diverged from the prototype on purpose since Remains became whole numbers, so this no longer runs
in CI and is expected to report differences; use it to see how far a change moves play.
`node scripts/offline-check.mjs` checks offline play and updates end to end in Chromium, and
`node scripts/game-check.mjs` checks what the game page decides by itself, such as pausing and resuming, how a Special Round
ends, and when a Best Score is saved.
`node scripts/icons.mjs` renders `assets/icons/icon.svg` to the PNG icons.

**After changing the Snake model, a motion or a Part in the Parts library,** run the parts-and-motion checker
(spec 12, rules 1 to 9):

```bash
npm run parts-check -- --proof
```

It plays the motion set on the model with the test Skin, once each with Plain's, Tiger's and Wolf's head shapes (and,
with `--proof`, the rule-breaking models), in four browsers at once, and writes `parts-check-report/index.html` (a
row per rule, with pictures of failing frames) and `results.json`. It exits with 1 on a fault that
`scripts/parts-check/known-faults.json` doesn't list, or a rule-breaking model that doesn't fail its rule. When a
fix removes faults, `--update-known` writes the shorter list; `--write-seams` writes the seam list,
`scripts/seam-list.json`. For a quick look: `--models tiger`, `--scenes turn,curl`, `--every 6`; `--only-proof` runs the rule-breaking
models alone. The Parts check workflow runs it on pull requests that change the model, as two jobs side by side:
every Skin's shapes, and the rule-breaking models.

## Publishing a version

Publishing is automatic. The Publish workflow (`.github/workflows/publish.yml`) runs when a merge to
`main` changes what the build reads: `src/`, `skins/`, `assets/icons/`, `docs/spec/rounds.json`,
`scripts/build.mjs` or the npm package files. A spec-only or docs-only merge publishes nothing. To
publish anyway, run it by hand: Actions → Publish → Run workflow.

It runs the tests, the offline check and the game page check, then `scripts/publish.sh`:

1. The version number is one more than the highest `game/v<N>/` folder on the `gh-pages` branch.
2. `npm run build -- <N>` writes `dist/`.
3. It pushes `game/v<N>/` and the launcher files to `gh-pages`, and waits for that Pages deploy.
4. Then it pushes `game/latest.json`. It goes last, so nothing points at a version before all of it
   is live.

`DRY_RUN=1 scripts/publish.sh` does all of that except the pushes. A published `v<N>/` never changes.
iPads pick up the new version in the background and switch on the way to the title screen (Exit) or at a cold start.

To roll back, edit `game/latest.json` on `gh-pages` to name the older version. The service worker
downloads the named version the next time the iPad is online, then drops newer ones, and the launcher
opens the named version. A game already open switches on its next way to the title screen. The next publish still
takes a new number, one past the highest folder.

## Preview Builds

A pull request that changes what the build reads (the same paths as Publish) also gets a Preview Build, to play on
the iPad before it merges. The Preview workflow (`.github/workflows/preview.yml`) runs `scripts/preview.sh publish
<N>` on each push: it builds the branch with `npm run build -- <K> --preview <N>` and pushes it to
`preview/pr<N>/v<K>/` on `gh-pages`, then points `preview/pr<N>/latest.json` at it. The workflow then comments the link,
`https://djspoons.github.io/snakes/preview/pr<N>/`, on the pull request, editing the same comment on each push. A
Preview Build never saves a Best Score, names the pull request in the version corner (`PR 42 v3`), and has no
service worker, so it never touches the game's offline copy. When the pull request closes, Preview Cleanup
(`.github/workflows/preview-cleanup.yml`) runs `scripts/preview.sh sweep`, which removes the Preview Build of every
closed pull request. It also runs daily, for a pull request closed while it had a merge conflict (GitHub runs no
pull request workflow then), and by hand (Actions → Preview Cleanup → Run workflow). Pull requests from forks get
no Preview Build.

Once the Preview Build is out and its link commented, the Preview workflow takes every screen twice, with `npm run
screens`: at the pull request's merge base with `main` (`--root`, a second checkout) and at the pull request. That
takes minutes, so the build comes first, and the comment says the screens are on their way.
`scripts/screens-compare.mjs` compares them with pixelmatch, and `scripts/preview.sh screens <N> <K> <folder>` adds
what changed to `preview/pr<N>/screens/v<K>/` in a second commit: a page with each changed view before, after and
their difference. The before and after pictures are WebPs and only the newest `screens/v<K>/` is kept, removing the
older ones in the same commit, so the site stays well under GitHub Pages' 1 GB. The comment then lists the changed screens, up to four inline, flagging any not in the pull
request's **Screens** section ([`docs/process.md`](docs/process.md)). If taking, comparing or publishing them fails,
the comment says so.

Publish and Preview both push to `gh-pages`. `scripts/gh-pages.sh` holds what they share: a push that loses the
race rebases onto the newer `gh-pages` and tries again, and the wait for the Pages deploy also accepts a later
deploy that holds the commit. Every day, after its sweep, Preview Cleanup also folds `gh-pages` history into one
commit of the same files (`scripts/preview.sh squash`), so a clone doesn't carry every Preview Build ever published:
history there is only a record of deploys. A push that read the old tip is refused and rebases onto the new one. `DRY_RUN=1 scripts/preview.sh publish <N>` builds and commits without pushing.

## License

This project is [REUSE](https://reuse.software)-compliant; `REUSE.toml` is the
authoritative mapping from paths to licenses.

- **Code** is licensed under the GNU General Public License, version 3 or
  (at your option) any later version. See [`LICENSE`](LICENSE).
- **Assets** in `assets/` and **prose** (the spec, research notes, READMEs and
  other Markdown files) are licensed under the Creative Commons
  Attribution-ShareAlike 4.0 International license. See
  [`LICENSES/CC-BY-SA-4.0.txt`](LICENSES/CC-BY-SA-4.0.txt) and
  [`assets/CREDITS.md`](assets/CREDITS.md) for attribution, including any
  third-party assets.

### For contributors

New source files should start with an SPDX header:

```js
// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later
```

Files without a header fall back to `REUSE.toml`. Check compliance with:

```sh
uvx --from 'reuse[charset-normalizer]' reuse lint
```

CI runs the tests, a build, the browser checks and this check on every pull request, and Preview publishes a
Preview Build of it if it changes the game. How a change goes
from an issue to a merged pull request is in [`docs/process.md`](docs/process.md).

By contributing, you agree that your code is licensed under GPL-3.0-or-later
and your assets and prose under CC-BY-SA-4.0.
