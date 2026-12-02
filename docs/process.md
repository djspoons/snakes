# How we work

How a change to Snakes goes from an idea to the kids' iPad. Commands are in the [README](../README.md);
words like Round and Bite mean what [`CONTEXT.md`](../CONTEXT.md) says.

**Roles.** Claude builds: it opens issues, writes the code, the spec changes and the tests, and opens pull
requests. The owner decides: they answer open questions, review and merge every pull request, and play
on a real iPad. Claude never merges.

## 1. Start from an issue

Every change starts from a GitHub issue, so the pull request can say `Fixes #N`. Pick the kind by what is
unknown:

| What's unknown | Issue | Body |
| --- | --- | --- |
| Nothing: the game breaks the spec | a bug | **Problem** (what happens, and what the spec says should), **Relevant code** (links pinned to a commit) |
| Only how to build it: the behaviour is clear | `enhancement` | what changes for the Player, and which spec sections it touches |
| What the game should do | `wayfinder:grilling` | **Question**, **What v1 does** (with spec links), the options |
| A fact we need first | `wayfinder:research`, `wayfinder:prototype` or `wayfinder:task` | **Question**, and when it's done |

A **wayfinder ticket** is for a question that needs the owner's judgement or a finding before anyone can
build. It closes with the decision written on the ticket. If the decision changes the game, an
`enhancement` issue (or the same pull request) carries it into the spec and the code. Use a wayfinder
**map** (an index issue with tickets as sub-issues, like the closed [#1](https://github.com/djspoons/snakes/issues/1))
only for an effort with many connected questions; a single big question is a standalone ticket.

## 2. Keep the spec true

[`docs/spec/v1.md`](spec/v1.md) is the game as it stands today, with the Round table in
[`rounds.json`](spec/rounds.json). When the spec and the code disagree, the spec wins, unless the owner
decides otherwise. So:

- A pull request that changes what the Player sees or feels changes the spec in the same pull request.
- A fix that brings the code back to the spec leaves the spec alone, unless the spec was unclear: then
  clarify it too (as [#47](https://github.com/djspoons/snakes/pull/47) did for `?round=1`).
- A new or renamed word goes into `CONTEXT.md` in the same pull request, and code uses the same word.
- `research/` is a record. Reports and surveys keep the date they were written; write a new one rather
  than editing an old one.

## 3. One change, one pull request

- **Branch:** one per issue.
- **Title:** what changes, in the imperative, from the Player's side where there is one ("Keep the touch
  that resumes, and keep waiting Rounds waiting"). Squash merging makes it the commit subject on `main`.
- **Body:** `Fixes #N`, then **Summary** (one bullet per behaviour, naming the file), then **Regression
  test** or **Testing** (what proves it, and what you ran).
- **Stacked:** when a change needs another open pull request, base it on that branch and say so at the
  top: "Stacked on #43; merge that first, then retarget this to `main`."

## 4. Prove it

Every pull request runs the checks for what it touches:

| If you change | Then |
| --- | --- |
| anything | `npm test` passes |
| `src/logic/` | add or extend a test in `test/` |
| tuned numbers, Bots or the Round table (`rules.js`, `bots.js`, `rounds.js`, `rounds.json`) | `npm run round-sim`; commit the new `targetTime` values and the report |
| what the game page decides (pausing, input, Best Score, testing aids) | extend `scripts/game-check.mjs` |
| the service worker, launcher, or `versions.js` | `node scripts/offline-check.mjs` and `--stub` |
| what's on screen | `npm run screens` and look at the contact sheet; ask the owner to check close calls on an iPad |
| a new source file | start it with the SPDX header (README, *For contributors*) |

A bug fix comes with a **regression test**: one that fails on `main` and passes with the fix. Say in the
pull request that you saw it fail.

CI runs the tests, a build, the game page check, both offline checks and `reuse lint` on every pull
request. A pull request merges only when all of them are green.

## 5. Merge and publish

The owner squash merges. A merge that changes what the build reads publishes a new version by itself
(README, *Publishing a version*). Publishing reruns the checks, so a red Publish run means the change is
**not live**: fix forward with a new pull request, as [#48](https://github.com/djspoons/snakes/pull/48)
did. iPads take the new version at the next new Game.
