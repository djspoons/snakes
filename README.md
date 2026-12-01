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
  launcher/   what sits at game/ and never changes: launcher page, service worker, manifest
test/       node --test tests of the logic            GPL-3.0-or-later
scripts/    build, dev server, Round simulation, checks
assets/     art: the app icons                       CC-BY-SA-4.0
docs/       the spec: the game as it stands today    CC-BY-SA-4.0 (prose)
research/   surveys, simulation reports, prototypes  CC-BY-SA-4.0 (prose), GPL-3.0-or-later (code)
LICENSES/   full license texts
REUSE.toml  which license applies to which path
```

In `src/logic/`, `rules.js` holds every tuned number; `world.js` is one Round's simulation; `bots.js` the
Bots and the Simulated Player; `rounds.js` the Round table, the formula and Target Time; `game.js` a Game
and its Score; `best.js` the Best Score. In `src/app/`, `main.js` runs a Game; `render.js` draws with
PixiJS; `screens.js` is the DOM over the canvas (top strip, cards, pause, end screen); `input.js` turns
fingers into steering and Boost; `versions.js` talks to the service worker.

## Working on it

Needs Node 22.

```bash
npm ci
```

The scripts that drive a browser (`npm run screens`, `offline-check.mjs`, `icons.mjs`) use Playwright's Chromium.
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

**Testing aids** (spec section 14): `?round=N` starts at Round N, and `?sim=easy|medium|good` lets a
Simulated Player play. A Game started either way never saves a Best Score, and Play again starts it the
same way.

**Checking every screen** without playing to it: `?screen=<name>` opens the game straight into one screen
(Round starts, playing, pause, the cleared and not-cleared cards, end screens) and holds it there. A picker in
the bottom right steps through them all (◀ ▶, or pick from the list), so on an iPad open
`?screen=start-round-1` and tap ▶. The screens are listed in `src/app/screenshow.js`. To reach `npm run dev`
from an iPad on the same Wi-Fi, use the computer's address, e.g. `http://192.168.1.20:8082/?screen=start-round-1`.

```bash
npm run screens
```

screenshots every screen on three iPad sizes in both orientations, in Chromium, and writes a contact sheet to
`screens/index.html` (`--only <names>`, `--devices mini,air,pro13`, `--scale 2`, `--no-insets`). Chromium
isn't Safari, so it's for layout; check anything close on a real iPad.

**After changing rules, Bots or the Round table,** rerun the Round simulation so Target Times stay true:

```bash
npm run round-sim
```

It writes `targetTime` into `docs/spec/rounds.json` and a report into `research/reports/` (`--runs 20`
for a quick look, `--no-write` to leave both alone).

`node scripts/diff-check.mjs` compares the logic with the playtested prototype's, Round by Round, and
`node scripts/offline-check.mjs` checks offline play and updates end to end in Chromium.
`node scripts/icons.mjs` renders `assets/icons/icon.svg` to the PNG icons.

## Publishing a version

Versions are whole numbers, one more each time (spec section 10). The site is the `gh-pages` branch.

1. `npm run build -- <N>` writes `dist/`.
2. Copy `dist/v<N>/` into the `gh-pages` branch's `game/` folder, along with the launcher files
   (`index.html`, `sw.js`, the manifest, the icons) if they changed. Push.
3. Then copy `dist/latest.json` and push again. It goes last, so nothing points at a version before
   all of it is there.

A published `v<N>/` never changes. iPads pick up the new version in the background and switch at the
next Play again or cold start. To roll back, publish `latest.json` naming the older version: the service
worker drops newer downloads it finds and fetches the named one.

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

CI runs the tests, a build and this check on every pull request.

By contributing, you agree that your code is licensed under GPL-3.0-or-later
and your assets and prose under CC-BY-SA-4.0.
