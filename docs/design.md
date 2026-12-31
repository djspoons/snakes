# How the game looks and talks

The rules for every screen, card and button: what goes where, what it says, and how it looks.

**This or the spec?** [`docs/spec/v1.md`](spec/v1.md) says what each screen does today. This says how any screen
should be made, including the next one. Where the game doesn't follow a rule yet, it's listed under
[Not there yet](#not-there-yet). A change to a rule is the owner's decision.

Every rule serves a kid with one finger on the glass who is still learning to read.

## Four rules

1. **A Bot is never yellow.** Yellow (`--me`) belongs to the Player: their Length, bar, Score, picks and rewards, and
   the game's title. Their Snake is yellow too, until they wear another Skin.
2. **One green button.** Green is the way forward, and tapping it always does something. A screen has at most one, and
   it's the easiest thing to hit.
3. **Strong symbols, easy words.** Each idea has one symbol, the same everywhere, with a short everyday word. During a
   Round there's little room, so symbols and numbers do most of the work.
4. **Nothing about the kid.** Spec section 1 has the promise. No screen asks for a name, an age or an account.

## Words

- One idea to a line, in short words: "Exit this Game?", not "Confirm quit".
- Talk to the Player as "you". Save the exclamation mark for good news.
- Lead with what went well. A failed Round shows how close you were, then "Try again!", with no "failed", "lost" or
  "game over".
- When something doesn't work, say what to do next.
- Sentence case, with the words from [`CONTEXT.md`](../CONTEXT.md) capitalized as they are there. No emoji.
- American spelling: color, center, gray.
- The install steps are for anyone who can read, older kids too. They're never labeled for grown-ups.

## Buttons

**Every button has a picture and a word, both inside it, and the word is a verb that says what will change.** Read it
as "When I tap this, I will…".

- **Say what changes for the kid,** not what the game does: Add egg, because an egg joins their shelf.
- **Make it true on the next screen.** A button that leads to the title screen isn't "Play again".
- **Name the thing when it isn't plain to see:** Copy egg link. Under a big picture of the egg, Keep is enough.
- **One change, one word, one picture,** wherever it happens.
- **Name the change instead of saying OK.** If nothing changes, it's Close.
- One to three words. A button that copies the browser's own keeps the browser's words.

| Button | Picture | Where | What changes |
| --- | --- | --- | --- |
| Play | ▶ | Title screen | A Game starts |
| Keep playing | ▶ | Pause screen, "Exit this Game?", the top strip while paused (no word) | The Round goes on |
| Exit | An open door | Pause screen (the card asks first), end screen | You leave the Game, back to the title screen |
| Save | ✓ | Settings, choosing a Skin † | The game uses your pick from now on |
| Add egg | ✓ | A friend's egg, the paste box | The egg joins your shelf |
| Pick | A paintbrush | Making an egg | You've picked this color. Next: "Keep this color?" |
| Pick again | ↻ | "Keep this color?" | Back to the colors |
| Keep | ✓ | "Keep this color?" | The egg is this color for good |
| Share | An arrow leaving a box | Title screen, "Your egg!" | A link goes to a friend |
| Claim it! | A pale egg | The unlock ribbon, under the Best | The card opens to make your own egg |
| Paste link | A chain link | Title screen | The link you copied goes into Snakes |
| Copy egg link | Two sheets | The egg page, a friend's egg on a laptop | The link is ready to paste |
| Add to Home Screen, Install | A plus in a box | Title screen, the egg page | Snakes gets its own icon |
| Get Snakes | A plus in a box | The egg page | The steps to add Snakes open |
| Close | ✕ | A card you can leave without doing it | Nothing. The card goes away |
| Settings, About | A gear, an "i" | Title screen | A card opens |

† Not in the game yet: choosing a Skin.

- **Save or Keep?** Save can be changed later. Keep is for good.
- **Settings and About are names.** That's for a button that only opens a place, and the card has the same name.
- **⏸ stands alone,** since the top strip has no room for a word, and so does the ▶ that takes its place while paused. The eggs on the shelf are things, not buttons.

A new button gets a row here before it's built. If its last column is hard to fill in, it may be doing two things.

**How they look.** Green (`#3fa34d`) moves forward, slate (`#3a4556`) is everything else, and red (`#c9463f`) is only
Exit on "Exit this Game?". Each sits on a solid, darker lower edge and sinks into it when pressed. White on green is
3.2:1, so a green button's word is bold and at least 19px. Anything to tap is at least 44px each way.
With a keyboard, the button Tab reaches shows a 3px ring in `--ink`, 3px clear of it.

## Cards

A card's buttons sit in one row at the bottom, always in view: green on the right, the other on the left.

| The card | Green | The other |
| --- | --- | --- |
| About, the install steps | None | Close |
| Settings, choosing a Skin † | Save | None |
| The paste box | Add egg | Close |
| A friend's egg | Add egg | None: there's no way to refuse |
| A friend's egg, in a browser that can't add Snakes (a laptop) | Copy egg link, above the row: once it's tapped, where to open the link takes its place | Close |
| Making an egg | Pick | Close |
| "Keep this color?" | Keep | Pick again |
| "Your egg!" | Share | Close |
| "Exit this Game?" | Keep playing | Exit, in red |

- **Does the card change anything?** Then it gets a green button that names the change. If the kid can leave without
  doing it, it gets a Close too.
- **A card with picks has only Save.** Nothing on it shows what was picked before, so nobody could tell what Close
  would leave them with. The check shows what Save will keep, and the pick counts when Save is tapped.
- **A tap outside the card, or Escape,** does the same as Close. With only one button, a tap outside does nothing and
  Escape does what the button does.
- **Pasting ends with one yes.** Add egg in the paste box puts the egg straight on the shelf, with no second card.
- **One card at a time,** and only while the Snakes are still. It opens with the focus on the card itself, so no button
  looks pressed.

**Are you sure?** Ask only when it can't be undone, and ask with a card, never a second tap on the same button.

- The title asks with the button's own verb, and both answers are verbs: "Exit this Game?" has Exit and Keep playing.
- The question is enough when it's plain what goes, as with leaving a Game. Add a line only for something a kid wouldn't
  guess.
- A tap outside, or Escape, goes back a step.
- The card has no timer, and its Exit sits clear of the button that opened it, so a double tap can't leave the Game.
- "Exit this Game?" takes the pause screen's place, over the dimmed Arena.

**Where it sits**

- **A card over the title screen** sits in the middle of the screen.
- **A card after a Round** (cleared, a Special Round's end, "life lost") sits in the middle of the room under the top
  strip, at least 24px from it. The Round is over, so there's no waiting head to keep clear. The card takes its full
  height from the start, with rows that come later only fading in, so it never moves.

**Size**

- A card is the screen's width less 16px each side, up to 480px. When the screen is wider than tall, About, the install
  steps and making an egg go up to 640px.
- When a card is too tall, tighten it before anything else: the gaps between its rows, its padding and its symbols
  shrink, never its words. The card after a Round does this on a short screen wider than tall, like a phone on its side.
- Its words are at least 16px. Sizing a card by the short side of the screen makes it too small on a phone on its side.
- Put things side by side before letting a card scroll.
- **Only About scrolls.** The install steps show every step at once, in two columns when the screen is wider than tall. (On a screen smaller than any phone we know of, they scroll rather than run off the top.)
  They only show in a browser, so leave room for its bars: check them at 375 by 548 and 667 by 320.

## Layout

The title screen has four places, each with one job:

| Place | Its job | What's there |
| --- | --- | --- |
| Top left | Friends | Share, Paste link |
| Top right | The game | Settings, About |
| Middle | You | The title, Play, the Best Score, and later your Snake |
| Bottom | Your collection, and news | The shelf, and one piece of news |

- **Something new goes in the place whose job it fits.** If it fits none, it goes on a card.
- **Each place has a limit:** two buttons in a corner, Play and one more button in the middle, one piece of news. When
  a place is full, a new thing replaces an old one, joins a card, or waits its turn.
- **The four corner buttons match:** small faint tiles with the picture over the word, in one color.
- **The pause screen is only about this Round:** Keep playing and Exit. Whether Settings joins them is
  [issue 273](https://github.com/djspoons/snakes/issues/273)'s to decide.
- **Nothing covers the Player's head while it waits.** The head and its ring sit in the middle of the screen, so on
  the pause screen "Paused" goes above it and the buttons below it, or to its left and right when the screen is well wider
  than tall, like a phone on its side or the iPad in landscape ([issue 310](https://github.com/djspoons/snakes/issues/310)).

**Room to breathe**

- Things in one place sit 6px to 16px apart. Different places are at least 24px apart.
- Rows share the empty space: the biggest gap is at most twice the smallest. Set gaps from the screen's height, since a
  phone is narrow but tall. One exception: on the title screen, Play stays near the middle (between a third and half of
  the way down upright), so the room under Play and the Best can be bigger than the gaps above
  ([issue 293](https://github.com/djspoons/snakes/issues/293)). The slot sits 40px under Play.
- Taller than wide, a screen is one column. Wider than tall, its rows sit side by side.
- Things that come and go, like the shelf and the news, keep their room while hidden, so Play never moves.

**When it's still tight,** make the title smaller, then put things side by side, then move something onto a card. The
24px gaps, the size of Play, 44px to tap and words a kid can read all stay.

**During a Round: the top strip**

The top strip is the only place on screen during a Round. Its job is how this Round is going, at a glance.

- **Five things at most,** left to right: the Round, the Lives, the progress toward the Goal, the clock, and ⏸. ⏸ is
  always last, and the only button. Something new for the strip replaces one of these or waits its turn, as in any full
  place. What a Power-up does shows on the Snake, never here.
- **No words.** The Round is a flag and its number, as on the Round start and the end screen. In a Special Round, its
  kind's symbol takes the flag's place, as on its Round start. The flag means Round and nothing else, so the end of the
  progress bar shows the Goal Length as a number on its own.
- **Fixed for the whole Round.** Its things and their places stay the same from the Round start to its end. While
  paused, ⏸ turns into ▶, which keeps playing; once the Round is over, ⏸'s place stays, empty.
- **One row,** at the top center inside the safe area, up to 500px wide, with a second line only when it's tight
  (below). Nothing in it runs past its ends.
- **What never shrinks:** the numbers, which keep their width as they tick, the symbols, and ⏸ at 44px.

**When the strip is tight,** close the gaps between its things from 12px to 6px, and the room at its ends from 10px
to 6px. If it still doesn't fit, or the bar would be shorter than 60px, the bar and its Goal number leave the row
together and make a second line 6px under it, the strip's full width. The Goal number always sits at the bar's end, on
the same line. A bar too short to see filling tells a kid nothing. A Special Round's "+N" stays in the row on every
phone we know of, 375px wide and up; only on a narrower screen does it take the second line too.

## Look

- **One dark theme.** The floor says what kind of Round it is. Keep a new floor as dark as the others, so every Snake
  stands out. `npm run skin-check` checks each Skin against every floor.
- **Color never carries a meaning alone.** A symbol, a word or a number says it too.
- **Nunito,** a rounded face the game carries with it, so the letters are the same on every device
  ([issue 311](https://github.com/djspoons/snakes/issues/311)): bold, or 600 for card text and small words, the Length numbers
  included. Numbers are the biggest thing on a
  screen, with the word that names one small beside it. Numbers that tick keep their width.
- **13px is the smallest** a kid ever has to read.
- **Only buttons have depth.** Cards are flat, dark and slightly see-through, with a 2px border.
- **Symbols** are simple, original drawings in chunky shapes with round ends, one color unless the color is the idea.
  Always the same pairs: flag for Round, star for Score, crown for Best, a tiny Snake for a Life.
- **The kids draw the art.** The Power-ups and the snake egg are redrawn from their drawings. Ask for a drawing before
  inventing one, and credit "The Snakes contributors", never a kid by name.
- **Motion** tells a story once, then rests. When the iPad asks for reduced motion, things go straight to where they
  end up. Nothing moves under a finger.

## Check a changed screen

Look at it on an iPad and a phone, each both ways round, and on the smallest phone, 375 by 667 and 667 by 375. Look at
it at its fullest and its emptiest. It's done when every answer is yes:

1. Is there at most one green button, and is it the first thing you see?
2. Does every button have a picture and a verb inside it, and a row in the table above?
3. On the title screen, are different places at least 24px apart, with the gaps above Play even? (Below Play may be bigger.)
4. Is Play in the same spot at its fullest and its emptiest?
5. Is every card wholly on the screen, with its buttons in view? Only About may have more to scroll to.
6. During a Round, is the top strip one row inside its own ends, with every number whole? Its fullest is a timed
   Special Round with two digits of Lives.

## Not there yet

Where the game breaks a rule today. A pull request that fixes one takes its row out, and changes the spec with it.

| Where | Today | Issue |
| --- | --- | --- |
