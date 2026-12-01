# Genre rules survey: arena-snake games

Ticket: djspoons/snakes issue 2, "Genre rules survey".
Question: which rules do arena-snake games commonly share, and where do they differ? The result is a menu of rule options, each with the genre's common default, for a later "Core rules" decision to choose from.

Terms follow [`CONTEXT.md`](../CONTEXT.md): **Arena**, **Snake**, **Player**, **Bot**. Where a game uses its own words (worm, powerline, mass, orbs), this survey uses ours.

## Games surveyed

| Game | Developer / notes |
|---|---|
| **Slither.io** (2016) | The genre's reference game. Browser and mobile. The app later added an offline mode against computer-steered Snakes ([PhoneArena](https://www.phonearena.com/news/Slither.io-app-gets-big-update-you-can-now-play-against-AI-plus-new-joystick-controls_id81799)). |
| **Snake.io** | Kooapps; originally Amelos Interactive, 2016 ([Snake.io wiki](https://breezewiki.com/snakeio/wiki)). Plays both online and offline ([App Store listing](https://apps.apple.com/us/app/id1104692136?l=en-us)). |
| **Worms Zone .io** | Casual Azur Games. Mobile and browser ([App Store](https://apps.apple.com/us/app/worms-zone/id1357967682), [CrazyGames](https://www.crazygames.com/game/worms-zone)). |
| **Wormate.io** | Browser and mobile; food is sweets and cakes ([CrazyGames](https://www.crazygames.com/game/wormateio), [Gamezebo](https://www.gamezebo.com/news/be-a-worm-eat-cakes-wormate-io-is-the-next-slither-io/)). |
| **Little Big Snake** | Browser and mobile; boost uses a separate energy meter ([CrazyGames](https://www.crazygames.com:443/game/little-big-snake-io), [App Store](https://apps.apple.com/app/little-big-snake/id1441412472)). |
| **Powerline.io** | Profusion Studios. Boost comes from riding close to other Snakes ([fan wiki](https://powerline-io.fandom.com/wiki/Powerline?oldid=524), [App Store](https://apps.apple.com/np/app/powerline-io/id1267397935)). |
| **Snake Rivals**, **Snake Clash.io** | Used as contrast for head-on rules and match formats ([BlueStacks review](https://www.bluestacks.com/blog/app-reviews/snake-rivals-review-en.html), [PocketGamer](https://www.pocketgamer.com/snake-rivals/snake-rivals-an-inventive-pvp-game-with-giant-snakes-is-available-now-for-ios-an), [CrazyGames](https://www.crazygames.com/game/snake-clash-io)). |
| **Battlesnake** | A grid-based programming game, not an arena-snake game. Included because its [official rules page](https://docs.battlesnake.com/rules) is the only fully documented first-party rule set found for head-on outcomes. |

### How reliable the sources are

None of these games publishes a complete rulebook. This session could not fetch pages directly: Wikipedia, slither.io, apps.apple.com and the other game sites were outside its allowed network. Every claim therefore comes from web-search excerpts of the pages cited. Confidence is marked as follows:

- **First-party:** the developer's own store listing, site or docs (Kooapps' [snake.io tutorials](https://snake.io/tutorials.php) and [blog](https://snake.io/blog/), App Store listings, [Battlesnake docs](https://docs.battlesnake.com/rules)).
- **Encyclopedic:** the Wikipedia article on Slither.io, read through mirrors ([IPFS mirror](https://ipfs.ssi.eecc.de/ipns/en.wikipedia-on-ipfs.org/wiki/Slither.io), [Kiwix mirror](https://kaweah.freedombox.rocks/kiwix/wikipedia_en_all_maxi_2023-10/Slither.io)).
- **Community:** fan wikis, guides, game-portal descriptions. These are good for "what players observe", weak on exact numbers.

## Rules the genre shares (the "genre core")

These rules hold in essentially every game surveyed and define the genre:

1. **Head into another Snake's body kills the Snake whose head hit.** The Snake whose body was hit is unharmed, whatever the two Snakes' sizes. Sources: Slither.io (Wikipedia mirrors: "If the player's snake's head collides with another slither's body, the player will die"), Snake.io ([wiki](https://breezewiki.com/snakeio/wiki); the [snake.io blog](https://snake.io/blog/) says "length doesn't matter… only contact between head and body", per a search excerpt), Worms Zone ([CrazyGames](https://www.crazygames.com/game/worms-zone)), Wormate ([dinogame.gg guide](https://dinogame.gg/blog/mastering-wormate-io/)), Powerline ([fan wiki](https://powerline-io.fandom.com/wiki/Powerline?oldid=524)).
2. **The core way to score kills is cutting off: steer in front of another Snake so its head runs into your body.** Big Snakes can also **encircle** ("coil") smaller ones. Sources: [Worms Zone](https://www.crazygames.com/game/worms-zone) ("cut in front of them, causing them to crash"), Snake.io App Store listing ("execute sharp cuts in front of other snakes so they run into your head and burst"), Slither.io coiling ([slitherio fan wiki, Strategies](https://slitherio-archive.fandom.com/wiki/Strategies?oldid=1353)), [Wormate](https://igre.games/en/wormate-io/).
3. **Food is scattered across the Arena. Eating it makes the Snake longer.** Score equals length. Slither.io shows "your length" on screen, and you only lose length by boosting or dying ([slitherio fan wiki, Length](https://slitherio-archive.fandom.com/wiki/Length?oldid=1438)).
4. **A dead Snake turns into food along the line where its body was.** That food is worth more than ordinary food, which makes kills, and "scavenging" near fights, worthwhile. Sources: Slither.io (Wikipedia mirrors; scavenger strategy on the [fan wiki](https://slitherio.fandom.com/wiki/Slither.io?oldid=1503)), Snake.io ([wiki](https://breezewiki.com/snakeio/wiki): eating pellets alone "takes longer than eating pellets off of a defeated snake"), Worms Zone ("they leave behind all the food they ate!"), Powerline ("die and drop food").
5. **Boost: hold a button for extra speed.** Section 3 covers how boost is paid for.
6. **Steering is continuous.** The Snake follows a pointer or joystick direction; there is no grid. The Snake.io [tutorial](https://snake.io/tutorials.php) covers joystick on mobile and mouse on PC.
7. **Play is endless with instant respawn, and a live leaderboard ranks Snakes by current length.** Slither.io shows the top 10 longest Snakes ([fan wiki leaderboard image](https://slitherio.gamepedia.com/File:Leaderboard.jpg)). Snake.io has a "real-time leaderboard" and players chase a best-length score per session, with Game Center leaderboards added later ([App Store](https://apps.apple.com/us/app/id1104692136?l=en-us)).

## Where games differ: the rule menu

Each section lists the options seen, marks the **common default**, and names which games use which option. The "Notes" lines only flag considerations that matter for this project. They are not decisions.

### 1. Head into another Snake's body

| Option | Used by |
|---|---|
| **A. The hitting Snake dies, whatever the sizes (default)** | Slither.io, Snake.io, Worms Zone, Wormate, Powerline (see core rule 1) |
| B. Size decides: a bigger Snake survives or eats the smaller one | Not observed for body hits in the main games. The closest is Snake Clash! (Supercent), where you hunt "snakes with lower levels than yours" ([search summary of App Store listing](https://apps.apple.com/us/app/snake-clash/id6449243946)) |
| C. A shield or invincibility power-up temporarily ignores hits | Snake.io "Super Pellets" give temporary invincibility ([snake.io blog, Live Events](https://snake.io/blog/how-to-play-live-events-in-snake-io/)). Snake.io "Health" Boost Cube ([blog](https://snake.io/blog/power-up-your-gameplay-with-boost-cubes-in-snake-io/)) |

Notes: Option A is what makes a tiny Snake dangerous to a huge one, which the genre treats as its central idea ([Gamezebo, "size doesn't always matter"](https://www.gamezebo.com/play/slither-io-proves-size-doesnt-always-matter/)).

### 2. Head-on-head

This rule is the least documented and the most varied.

| Option | Used by |
|---|---|
| **A. Treated as head-into-body: whichever head ends up touching the other's body dies. In practice it is close to random, or both die (default, by observation)** | Slither.io: community reports vary. One player reports both died ([itch.io post](https://itch.io/post/8075149)). Snake.io's blog warns that a mistimed "U-Cut" turn "causes both heads to collide" ([snake.io movement tricks](https://snake.io/blog/snake-io-movement-tricks-to-level-up-your-game/)) |
| B. Both die | Snake Clash.io: "if two snakes collide head-on, both are taken out" ([CrazyGames](https://www.crazygames.com/game/snake-clash-io)) |
| C. The longer Snake survives; equal lengths both die | Battlesnake, documented first-party ([rules](https://docs.battlesnake.com/rules)). The Slither.io fan wiki claims "the smaller snake will always die" at equal speed, but that boosting flips the outcome (search excerpt of [slitherio fan wiki](https://slitherio-archive.fandom.com/wiki/Snake?oldid=1676); community claim, unverified) |
| D. The smaller Snake wins | Snake Rivals, per one review ([BlueStacks](https://www.bluestacks.com/blog/app-reviews/snake-rivals-review-en.html); single source) |

Notes: no single default exists. Real-time games mostly skip a special head-on rule and let body-contact geometry decide. For kids, a rule they can predict (B or C) may matter more than matching other games.

### 3. Own body

| Option | Used by |
|---|---|
| **A. Harmless: a Snake passes through itself (default)** | Slither.io: "the head of a snake can go through its own body safely" ([Tom Rocks Maths paper on Slither.io collision risk](https://tomrocksmaths.com/wp-content/uploads/2026/06/an_approach_to_modelling_collision_risk_in_slither.io-artin-ghadar.pdf)). Guides contrast this with classic Snake ("you can cross over your own body as much as you want"). Coiling (core rule 2) depends on it. Worms Zone reportedly works the same way (single source, [CrazyGames](https://www.crazygames.com/game/worms-zone)) |
| B. Fatal, as in classic Snake | Powerline.io: "move head-first into yourself, other players, or the border, you die" ([CrazyGames FR](https://www.crazygames.fr/jeu/powerlineio)). Battlesnake ([rules](https://docs.battlesnake.com/rules)) |

Notes: a Snake.io blog line says the Hook Turn "risks self-elimination" ([movement tricks](https://snake.io/blog/snake-io-movement-tricks-to-level-up-your-game/)). That may refer to running into others while turning; not confirmed.

### 4. Arena edge

| Option | Used by |
|---|---|
| **A. A fatal wall: touching it kills the Snake (default)** | Slither.io: "If a snake hits the border, the player loses the game" (Wikipedia mirrors). Snake.io: "must not hit the wall or other snakes" ([wiki](https://breezewiki.com/snakeio/wiki)). Powerline ([CrazyGames FR](https://www.crazygames.fr/jeu/powerlineio)). Little Big Snake: "run into the terrain" eliminates you ([search summary](https://www.twoplayergames.org/game/little-big-snake)) |
| A1. Edge death drops no food | Slither.io: the Snake "will not turn into the aforementioned pellets" (Wikipedia mirrors; [TV Tropes](https://tvtropes.org/pmwiki/pmwiki.php/Videogame/Slitherio)). So a Snake can deny its mass to others by hitting the wall |
| B. A soft wall: the Snake slides along it or is pushed back | Not observed in the surveyed games |
| C. Wraparound: leave one side, appear on the opposite side | Not observed in arena-snake games. It is a classic-Snake variant |

Notes: Worms Zone sources conflict on whether the border is fatal ([CrazyGames](https://www.crazygames.com/game/worms-zone) vs. other excerpts). Wormate: no reliable source found. In Slither.io, players use the fatal edge to trap others by herding a smaller Snake toward it ([fan wiki comment](https://slitherio.fandom.com/wiki/Talk:Gameplay_Mechanics/@comment-32003379-20191109165547)).

### 5. Food and growth

| Option | Used by |
|---|---|
| **A. Small food scattered everywhere and respawning; each piece adds a little length (default)** | All games surveyed |
| **B. Bigger or brighter food from dead Snakes, worth more (default)** | Slither.io, Snake.io, Worms Zone (core rule 4) |
| C. Themed food sizes (larger food gives more growth) | Wormate (sweets, donuts, cakes; [igre.games](https://igre.games/en/wormate-io/)). Snake Clash.io: "the larger the food, the bigger the snake becomes" ([CrazyGames](https://www.crazygames.com/game/snake-clash-io)) |
| D. Temporary power-ups | Snake.io Boost Cubes: Magnet, Speed, 3x Multiplier, Health ([blog](https://snake.io/blog/power-up-your-gameplay-with-boost-cubes-in-snake-io/)). Wormate: magnet, speed, sharper turning, multiplier ([CrazyGames](https://www.crazygames.com/game/wormateio), [Gamezebo](https://www.gamezebo.com/news/be-a-worm-eat-cakes-wormate-io-is-the-next-slither-io/)). Worms Zone potions: 5x food, show where Snakes died, speed, sharper turning ([CrazyGames](https://www.crazygames.com/game/worms-zone)) |
| E. Food also fills a separate energy meter for boosting | Little Big Snake ([search summary](https://www.crazygames.com:443/game/little-big-snake-io)) |

How growth looks: Snakes get longer and, in Slither.io, thicker. The camera zooms out slowly as the Snake grows ([fan wiki, Length](https://slitherio-archive.fandom.com/wiki/Length?oldid=1438)).

### 6. Boost and its cost

| Option | Used by |
|---|---|
| **A. Boost burns length; the lost length drops behind as a trail of small food anyone can eat (default)** | Slither.io: "The mass that is lost from the boost appears as a line of small pellets" (Wikipedia mirrors). Snake.io: "eject mass to boost your speed" ([App Store](https://apps.apple.com/us/app/id1104692136?l=en-us)). Worms Zone: speed "consumes your score" ([CrazyGames](https://www.crazygames.com/game/worms-zone)). Wormate: burns mass while held |
| B. Boost uses a separate energy meter that food refills; length is unaffected | Little Big Snake |
| C. Boost is earned by riding next to another Snake ("drafting") | Powerline.io: speed when "in close proximity to other powerlines, but not their own" ([fan wiki](https://powerline-io.fandom.com/wiki/Powerline?oldid=524)) |
| D. Boost only from a timed pickup | Worms Zone green potion and Snake.io Speed cube, in addition to A |
| E. No boost | Not observed in the main games |

Notes: under A, a Snake too short to boost cannot boost; the minimum length is game-specific and undocumented. A also lets boosting Snakes "cut off" others, the core kill move (Snake.io Switch tips, [blog](https://snake.io/blog/snake-io-nintendo-switch-gameplay-tips/)).

### 7. What a dead Snake leaves behind

| Option | Used by |
|---|---|
| **A. Its whole length becomes food along its body line (default)** | Slither.io, Snake.io, Worms Zone, Powerline, Little Big Snake ("nectar") |
| A1. Death food glows or is worth more than ordinary food | Slither.io (community claim), Snake.io wiki |
| B. Nothing (Snake vanishes) | Slither.io, but only for death at the Arena edge (section 4) |
| C. Food only for the killer | Not observed. Death food is free for anyone to eat in every game surveyed |

### 8. Arena shape and size

| Option | Used by |
|---|---|
| **A. One large circle with a fatal edge (default)** | Slither.io ("circular game board", Wikipedia mirrors) |
| B. Rectangle or square with walls | Snake.io has walls ([wiki](https://breezewiki.com/snakeio/wiki)), but its shape was not confirmed |
| C. Terrain or obstacles inside the Arena | Little Big Snake ("terrain"). Snake.io "Hazard Run" mode adds obstacles ([blog, Facebook Instant modes](https://snake.io/blog/exploring-snake-io-game-modes-on-facebook-instant/)) |
| D. Shrinking Arena (battle royale) | Snake Rivals, 50 Snakes, last one standing ([PocketGamer](https://www.pocketgamer.com/snake-rivals/snake-rivals-an-inventive-pvp-game-with-giant-snakes-is-available-now-for-ios-an)) |

Size: online games use Arenas many screens wide, sized for dozens to hundreds of Snakes. The view shows a small window around your Snake and widens as you grow. No game surveyed publishes Bot counts or Arena sizes for an offline mode. Those are open questions for the Arena ticket.

### 9. Rankings, leaderboards and match format

| Option | Used by |
|---|---|
| **A. Live top-N list (top 10) of current lengths, plus your own length or rank (default)** | Slither.io ([leaderboard](https://slitherio.gamepedia.com/File:Leaderboard.jpg)). Snake.io "real-time leaderboard" |
| **B. Endless session; death ends the run, and you restart small (default)** | Slither.io, Snake.io, Worms Zone, Wormate |
| C. Personal or global best score across sessions | Snake.io (best length per session; Game Center leaderboards) |
| D. Timed rounds or goals | Snake Rivals Gold Rush (3 minutes, most kills) and Classic mode ([BlueStacks](https://www.bluestacks.com/blog/app-reviews/snake-rivals-review-en.html)). Snake.io live events with quests ([blog](https://snake.io/blog/how-to-play-live-events-in-snake-io/)) |
| E. Last Snake standing | Snake Rivals battle royale |
| F. Kill count shown | Common alongside length (Snake.io, Worms Zone); a secondary stat, not the ranking key |

## Summary: the default rule set

If a game copied the genre's most common choice on every row, it would play like this:

- Head into another Snake's body: **the hitting Snake dies**, regardless of size.
- Head-on-head: **no special rule**; contact geometry decides, often both die. (No real consensus; the most-varied rule.)
- Own body: **harmless**.
- Arena edge: **fatal wall** (Slither.io additionally drops no food on edge deaths).
- Food: **small food everywhere and respawning**; death food is richer.
- Boost: **hold to speed up; costs length, dropped as a food trail**.
- Dead Snake: **becomes food along its body**, free for anyone.
- Arena: **one big circle**, view centred on your Snake, zooming out as you grow.
- Ranking: **live top-10 by current length**; endless play, respawn small.

## Open questions this survey could not settle

- Exact head-on outcomes in Slither.io and Snake.io. Neither has published a rule, and community claims conflict.
- Whether the Worms Zone and Wormate edges are fatal.
- Snake.io's Arena shape, and any game's Arena size or Bot count in an offline mode.
- Exact numbers: boost drain rate, minimum length to boost, food value. These need hands-on measurement if exact values matter. The design can tune its own numbers.

Re-running this with direct page access would firm up the community-sourced rows. That needs the session's network to allow en.wikipedia.org and the game sites.
