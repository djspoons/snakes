# Manual testing

How a grown-up tries a change on a real device, and how Claude writes the checklist for it. What only a real
device shows is in [`testing.md`](testing.md) (*Manual check*); the aids themselves are in
[`spec/v1.md`](spec/v1.md) section 14.

## Where to try it

| Where | Address | Use it for | It can't show |
| --- | --- | --- | --- |
| **Preview Build** | `https://djspoons.github.io/snakes/preview/pr<N>/` | A pull request before it merges. Each push updates it, and its comment links every changed screen. | Anything saved: it never keeps a Best Score, Charms or settings (a Steering picked there lasts until the page closes). Offline play and updates: it has no service worker. Installing on Android: it has no manifest. |
| **The published game** | `https://djspoons.github.io/snakes/game/` | After a merge, once the Publish run is green. Installing, offline play, what's kept across launches. | Nothing is held back, so testing aids are the only way to skip ahead. |

On the iPad, Add to Home Screen works from either one: the icon keeps the address it was added with.

## Testing aids

Add them to either address. None of them but `?skin=` and `?back=` saves a Best Score or Charms, or sends a Count.

| Aid | What it does | When to use it |
| --- | --- | --- |
| `?screen=<name>` | Opens one screen and holds it, with a picker in the corner (◀ ▶) to step through the rest. `&bar=0` hides the picker. Names are in `src/app/screenshow.js`. | Checking how a screen looks, on the iPad and the phone and both ways round, without playing to it. The Preview comment links the changed ones. |
| `?round=N` | Skips the title screen and starts at Round N. | Playing a later Round, a Special Round (4, 8, 12…), or how a timed Round feels. |
| `?sim=easy\|medium\|good\|expert` | Skips the title screen; a Simulated Player plays. | Watching a whole Game go by: Rounds clearing, the end screen, how hard Bots press. |
| `?best=N` | The title screen takes N as the Best Score: its slot, and at 500 or more, the "You've unlocked an egg!" ribbon under it. | Trying the unlock, the color picker and sharing your egg without playing to a Best of 500. With `?as=app` on a Preview Build: `?as=app&best=600`. |
| `?skin=tiger\|wolf\|cute\|eagle\|humm\|mtn\|frisco` | Puts that hidden Skin on the Player's Snake; Bots keep Plain. Unlike the aids above, it changes only the look: the Game saves its Best Score and Charms and sends its Counts as usual. | Trying Tiger, Wolf, Cute, Eagle, Hummingbird, Mountain Kingsnake or Frisco Garter in play, and checking the frame rate with it (`?skin=tiger&round=4` for a Swarm). |
| `?back=fin\|spikes` | Puts Shark's fin or Fire's spikes on the Player's back, over whatever Skin it wears. Changes only the look, like `?skin=`. | Trying the Parts on the back before the Shark and Fire Skins exist. |
| `?skinall=1` | With `?skin=` or `?back=`, every Snake wears that Skin (and Part on the back), Bots too. Changes only the look. | Checking the frame rate with a Skin's Parts, such as a tail end or spikes, on every Snake (`?skin=cute&skinall=1&round=4` for a Swarm, `?back=spikes&skinall=1&round=4`). |
| `?update=none` | The page never takes another version by itself: not on the title screen, not at Exit. A reload goes back through the launcher to the newest. | Trying an older version on the published game: open `game/v<N>/?update=none`. |
| `?as=app` | A browser tab acts as the Home Screen app: the Best in the slot, the shelf of Charms, Paste link, the one-OK card for a friend's egg. | Trying what only the app shows, on a Preview Build or a device where you'd rather not install it. |

Aids combine: `?round=8&sim=good` watches a Feast.

**Diagnostics mode** isn't an address: a triple tap on "Snakes" on the title screen, or on the Round badge, shows
the frame rate, how long the Snakes take to place and draw, and the start-up times. Use it for the 60 fps check, with Low Power Mode off.

## Charm links

`node scripts/charm-link.mjs <color>` prints a Charm link for an egg of that color, with a fresh tag each run.
- `--preview <N>` points it at pull request N's Preview Build.
- `--as-app` adds `?as=app`, so the egg arrives as it would in the Home Screen app.

Send links to the device by Messages, so the preview shows as a friend would see it.

## What needs the published game

Some things only happen once the game is installed for real, so they're checked after the merge:
- On Android, a tapped Charm link opening the installed app, and the app and Chrome sharing what they keep.
- An egg or a Best still there after quitting and reopening the app.
- Offline play, Airplane Mode, and taking a new version.

## Writing the checklist

When Claude hands a pull request over (`process.md`, step 5), its comment lists what to try:
- Say **where**: the Preview Build, or the published game after the merge, and on which device.
- Give **ready-made links**, with the aids already in them, so each step is one tap.
- One thing per step, then **what you should see**.
- Say what the Preview Build **can't** show, and leave those steps for after the merge.
