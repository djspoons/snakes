# Title screen mock (issue #51)

Written 2026-12-07, while settling [#51](https://github.com/djspoons/snakes/issues/51). A throwaway mock, not
game code: it places the title screen's elements, as decided on #51, over the real game page, so the layout can
be looked at before it's built.

- `overlay.js` builds the title screen over the page, in one of these states: `app-best`, `app-best-big`,
  `tab-empty`, `tab-install` (a placeholder for [#72](https://github.com/djspoons/snakes/issues/72)'s install
  card), `about` and `link-copied`.
- `mock.mjs` opens the game at `?screen=start-round-1` (Round 1's Arena), puts the mock over it, and screenshots
  every state on three iPad sizes in both orientations:

  ```bash
  node research/prototypes/title-screen/mock.mjs
  ```

  It writes `screens/title-mock/index.html` (a contact sheet; `screens/` isn't committed) and
  `screens/title-mock/standalone.html`, one self-contained page to open on an iPad and tap through the states.

Chromium isn't Safari, so fonts differ. The Arena behind is held still, and the mock leaves the Player's waiting
Snake and its ring where the game draws them, in the middle of the screen.
