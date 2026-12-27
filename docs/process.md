# How we work

How a change to Snakes goes from an idea to the kids' iPad. Commands are in the [README](../README.md);
words like Round and Bite mean what [`CONTEXT.md`](../CONTEXT.md) says.

**Roles.** Claude builds: it settles questions with the owner, writes the code, the spec changes and the
tests, opens the pull request and sees it through review. The owner decides: they answer questions, merge
every pull request, and play on a real iPad. Claude never merges.

Every change takes the same six steps:

1. [Settle the questions](#1-settle-the-questions)
2. [Build, prove, and open a pull request](#2-build-prove-and-open-a-pull-request)
3. [Answer CI and the review](#3-answer-ci-and-the-review)
4. [Answer the review of the fixes](#4-answer-the-review-of-the-fixes)
5. [Hand it to the owner](#5-hand-it-to-the-owner)
6. [Follow it through publishing](#6-follow-it-through-publishing)

## 1. Settle the questions

Before writing code, get every question about what the game should do answered by the owner. Done when
nothing about the behavior is left to guess, and each answer is written down on an issue.

| The change | Issue |
| --- | --- |
| A **big** effort: many connected questions | a wayfinder **map** (an index issue, label `wayfinder:map`, like the closed [#1](https://github.com/djspoons/snakes/issues/1)) with one ticket per question as sub-issues |
| A **smaller** change with an open question | a `wayfinder:grilling` ticket: **Question**, **What v1 does** (with spec links), the options; grill the owner until it is decided |
| A question that needs a finding first | a `wayfinder:research`, `wayfinder:prototype` or `wayfinder:task` ticket |
| No open question: a bug against the spec, or a clear `enhancement` | the issue itself: **Problem** (what happens, what the spec says should), **Relevant code** (links pinned to a commit, so the lines don't drift) |

A ticket closes with its decision written on it. The pull request that builds the decision says
`Fixes #N` for the issue it builds.

## 2. Build, prove, and open a pull request

### Keep the spec true

[`docs/spec/v1.md`](spec/v1.md) is the game as it stands today, with the Round table in
[`rounds.json`](spec/rounds.json). When the spec and the code disagree, the spec wins, unless the owner
decides otherwise.

- A change to what the Player sees or feels changes the spec in the same pull request.
- A change a kid would notice and want to hear about (something new to do or see, or play that works differently)
  also adds one line for the About card's What's new to [`src/app/changes.js`](../src/app/changes.js), written for a
  kid: short and plain. **Always at the top:** the newest change is first, so when `main` has gained lines since
  the branch started, after a rebase or merging `main` in, put this pull request's line above them. Small
  visual improvements (smoother Snake motion, a tidier card), bug fixes, process, tests and tooling get no line, even
  when they change the spec or a screen.
- A fix that brings the code back to the spec leaves the spec alone, unless the spec was unclear: then
  clarify it too (as [#47](https://github.com/djspoons/snakes/pull/47) did for `?round=1`).
- A new or renamed word goes into `CONTEXT.md` in the same pull request, and code uses the same word.
- Write American spelling (color, center, gray, behavior) on screen, in docs and in comments. Names in code use it too. A
  saved name that changes spelling is still read in its old spelling, as eggs kept in `localStorage` with `colour`
  are, so older saves still load.
- `research/` is a record. Reports and surveys keep the date they were written; write a new one rather
  than editing an old one.

### Prove it

Every test you add or change meets the criteria in [`testing.md`](testing.md).

| If you change | Then |
| --- | --- |
| anything | `npm test` passes |
| `src/logic/` | add or extend a test in `test/` |
| tuned numbers, Bots, the Round table or the Score (`rules.js`, `bots.js`, `rounds.js`, `rounds.json`, `game.js`) | `npm run round-sim`; commit the new `targetTime` values and the report |
| a Skin, or a Part in the Parts library | `npm run skin-check` passes |
| what the game page decides (pausing, input, Best Score, testing aids) | extend `scripts/game-check.mjs` |
| the service worker, launcher, or `versions.js` | `node scripts/offline-check.mjs` and `--stub` |
| the Snake model, a motion or a Part in the Parts library (`mesh3d.js`, `slither.js`, a Skin's `parts`) | `npm run parts-check -- --proof` passes (the Parts check workflow runs it too); when a fix removes known faults, commit the shorter `scripts/parts-check/known-faults.json` (`--update-known`) |
| what's on screen | it passes the check in [`design.md`](design.md) (*Check a changed screen*); `npm run screens` and look at the contact sheet; list the screens it means to change under **Screens** in the pull request; ask the owner to check close calls on an iPad |
| a new source file | start it with the SPDX header (README, *For contributors*) |

A bug fix comes with a **regression test**: one that fails on `main` and passes with the fix. Say in the
pull request that you saw it fail.

### Open the pull request

Every change, however small, goes through a pull request to `main`.

- **Branch:** one per issue.
- **Title:** what changes, in the imperative, from the Player's side where there is one ("Keep the touch
  that resumes, and keep waiting Rounds waiting"). Squash merging makes it the commit subject on `main`.
- **Body:** `Fixes #N`, then **Summary** (one bullet per behavior, naming the file), then **What's new**, then
  **Screens** if it gets a Preview Build, then **Regression test** or **Testing** (what proves it, and what you ran).
- **What's new:** a `## What's new` section quoting the line the pull request adds to `src/app/changes.js`, or
  "None" when it adds none (*Keep the spec true*, above, says which changes get a line). The owner approves the wording at review.
- **Screens:** a `## Screens` section listing, as bullets, each screen the change means to alter, by its
  `?screen=` name in backticks (`src/app/screenshow.js`), and what changes on it; or "None". Write it when
  opening the pull request: the Preview workflow reads it at each push, not when the description is edited.
- **Stacked:** when a change needs another open pull request, base it on that branch and say so at the
  top: "Stacked on #43; merge that first, then retarget this to `main`."

If the pull request changes what the build reads, the Preview workflow publishes a Preview Build of it and
comments the link (README, *Preview Builds*). Each push updates it. If no comment comes, check the Preview run.
A few minutes later, the comment also shows the screens before and after: which changed, up to four of them
inline, and, flagged, any screen that changed but isn't in the **Screens** list. That is how the owner
reviews what's on screen, so look at it after each push too.

Then wait for the automated review. An automated reviewer reviews the pull request by itself when it is
opened and again after each push; don't request one. Which reviewer it is can change, so don't count on a
particular bot, command or check run: a review or review comments on the pull request from a reviewer
that isn't the owner is what counts.

If no review posts within about 10 minutes of opening the pull request or pushing to it, first check the
pull request's reviews and comments directly (see *Look, don't wait* in step 3). If there's still none,
comment on the pull request at-mentioning the owner (`@djspoons`): the reviewer may be down or out of
budget, and only the owner can fix that. Answer CI in the meantime.

## 3. Answer CI and the review

CI runs the tests, a build, the game page check, both offline checks and `reuse lint` on every push.
Done when CI is green on the latest commit and every review comment has a reply.

**Look, don't wait.** A review, a CI result or a Publish run can reach you late, or not at all. If one hasn't
reported within about 10 minutes of when you expect it, here and in steps 4 to 6, check the pull request's
reviews, comments and checks, or the run, directly.

- **CI red:** fix the cause and push. A flaky check is a bug in the check: fix the check (as
  [#48](https://github.com/djspoons/snakes/pull/48) did), never skip it.
- **A comment that's right:** fix it, push, and reply on its thread with "Fixed in `<sha>`." and what
  changed, including any test you added for it.
- **A comment that's wrong, or out of scope:** reply on its thread with the reason. Out of scope means an
  issue for it; link the issue.
- **A screen flagged as changed but not listed:** find out why. If it shouldn't change, fix it and push. If it
  should, add it to **Screens** and say why in a comment on the pull request. Either way, before step 5.
- **The screens comparison failed** (the Preview comment says so): fix the cause, as for CI red.

## 4. Answer the review of the fixes

Each push brings a new automated review. Once the fixes are pushed, wait for the review of the latest
commit as in step 2, and answer what it raises as in step 3. Done when CI is green on the latest commit,
that commit has been reviewed, and every comment from every review has a reply. If step 3 pushed nothing,
the latest commit has already been reviewed: go on to step 5.

## 5. Hand it to the owner

Assign the pull request to the owner and wait for them to merge it:

```sh
gh api -X POST repos/djspoons/snakes/issues/<N>/assignees -f 'assignees[]=djspoons'
```

When it has a Preview Build, say so in a comment that links it, and list what to try on the iPad
([`manual-testing.md`](manual-testing.md) says how to write that list), starting
with the changed screens (the Preview comment links each one on the iPad). The owner can play it before merging.

Answer the owner's review comments as in step 3. If they ask for changes, make them on the same pull
request.

## 6. Follow it through publishing

A merge that changes what the build reads publishes a new version by itself (README, *Publishing a
version*): the Publish workflow reruns the checks, then pushes to GitHub Pages. Watch the CI and Publish
runs on `main` for the merge. Done when both are green, or when a fix is open:

- **Publish red** means the change is **not live**. Find the cause, open an issue for it, and fix it
  through these same steps.
- **A change to publishing itself** (`scripts/publish.sh`, `scripts/gh-pages.sh`,
  `.github/workflows/publish.yml`) publishes nothing when merged, since those paths don't trigger Publish. Ask the owner to run it by hand (Actions →
  Publish → Run workflow), and watch that run. The same goes after a fix for a red Publish: what it was
  publishing isn't live until a run succeeds.
- iPads take the new version on the title screen, or at the next new Game.
