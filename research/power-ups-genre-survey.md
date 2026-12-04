# Power-ups in the genre

Research for the ticket *Power-ups in the genre* (djspoons/snakes issue 77), part of *Map: Power-ups in the Arena* (issue 76). Researched 2026-12-02.

**Question.** What do Power-ups look like across arena-snake games and nearby casual games kids play? Which kinds are common, how do they appear, how long do they last, what happens when a second one is eaten, how is an active ability shown, do computer-steered Snakes use them, and what do players call fun versus unfair or confusing?

This is input to the starter-set decision (*Choose the starter set*, issue 79), not the decision itself. Facts and patterns only: no game's names, art or exact combinations are meant to be copied. Terms follow [`CONTEXT.md`](../CONTEXT.md): **Arena**, **Snake**, **Player**, **Bot**, **Food**, **Remains**, **Boost**, **Boost budget**, **Bite**, **Bounce**, **Power-up**, **Round**. Where a game uses its own words (potions, cubes, pickups, orbs, items), this survey uses ours. The genre's core rules are in [`genre-rules-survey.md`](genre-rules-survey.md), and what players say about the genre in general is in [`player-reviews.md`](player-reviews.md). This survey doesn't repeat them.

## Games surveyed

| Game | Why it's here |
|---|---|
| **Snake.io** (Kooapps) | Arena-snake. Timed Power-ups ("Boost Cubes") and an invincibility pickup in live events. |
| **Snake Rivals** (Supersolid) | Arena-snake built around Power-ups, some of which hit other Snakes. |
| **Worms Zone .io** | Arena-snake with timed "potions" scattered in the Arena. |
| **Wormate.io** | Arena-snake with seven or so Power-up kinds, including a random one. |
| **Little Big Snake** | Arena-snake whose Power-ups include one that stops the boost meter draining. |
| **Snake Royale** (MiroPets) | A small arena-snake game with a published spawn cap and spawn rate. One source; used for numbers only. |
| **Slither.io** | Contrast: the genre's reference game has no Power-ups at all, only boost. |
| **Curve Fever Pro** (successor to *Achtung, die Kurve!*) | Not an arena-snake game but its nearest relative: lines that steer and kill on contact. Its pickups are colour- and shape-coded by who they affect, and its forum has direct complaints about deaths caused by an opponent's pickup. |
| **Pac-Man**, **Super Mario** (Super Star), **Mario Kart** | Casual games most kids know. The classic references for invincibility, for showing time running out without words, and for items that hit other players, computer-steered ones included. |

### How far to trust the sources

This session could not fetch any page directly: every game site, store, wiki and forum was outside its allowed network. **Every claim comes from web-search excerpts** of the pages cited, as in the earlier research files. Confidence is marked as follows:

- **First-party:** the developer's own blog, store listing or official wiki: the [Snake.io blog](https://snake.io/blog/), [App Store listings](https://apps.apple.com/pk/app/id1440185894?l=en-gb), the [Curve Fever Pro wiki](https://wiki.curvefever.pro/pickups) and [update notes](https://forum.curvefever.pro/t/curve-fever-pro-update-notes-09-04-2020-2-0-8/11287), and the interview with *Mario Kart*'s director.
- **Community:** fan wikis, guides, game-portal pages, forum threads and store reviews. These are good for "what players see and feel", weak on exact numbers. Two sources often disagree on a duration; both are given.
- **Unverified:** marked where a claim has one weak source or comes from my own knowledge rather than a source.

Game versions change. Durations from 2019–2026 sources may not match the games today.

## TL;DR

1. **Kinds cluster into a few families.** Almost every game has a **magnet** (wider Food pull), a **speed** effect, and a **Food multiplier**. Many add a **wider view** or **sharper turning**. Fewer have **rule-bending** kinds: **invincibility or a shield**, **ghosting** through other Snakes, and kinds that **hit other Snakes** (shrinking, slowing, reversing their controls).
2. **Durations split by kind.** Self-only kinds that change a number last about **8–20 seconds** (Snake.io's four last 19 s). Rule-bending kinds and kinds that hit others are much shorter: **2–5 seconds**, or "a few seconds", or one collision.
3. **What happens on a second pickup is almost never documented.** The design writing found lays out the options (refresh, extend, stack up to a cap, upgrade, replace) and says to pick one up front.
4. **Showing without words has strong classics.** The Snake itself changes look (flashing colours, a ghostly or thinner body). The look **flashes or speeds up just before it ends** (Pac-Man's ghosts flash white; Super Mario's star music speeds up). Curve Fever codes each pickup in the Arena by **colour and shape** for who it affects.
5. **No arena-snake game documents its Bots using Power-ups.** *Mario Kart*'s computer racers do use items, and players widely suspect they get better items and aim at the human. That suspicion, not the items, is what reads as unfair.
6. **Players like Power-ups that help them, and dislike being killed by someone else's.** The clearest complaints are deaths caused by an opponent's pickup ("grabs the thick and speed… and made me die"), **reversed controls** (removed from Curve Fever's main mode after complaints), shielded Snakes running over others, pure luck in what appears, Power-ups appearing right in front of a big Snake, and an ability failing at the moment it mattered.

## 1. Kinds

### What each game has

| Game | Kinds | Source and confidence |
|---|---|---|
| **Snake.io** | Magnet (pulls nearby Food), Speed, 3× Food value, "Health" (gain Length without eating, briefly). Live events add a pickup that gives **invincibility and a speed boost** for a short time | First-party: [Boost Cubes post](https://snake.io/blog/power-up-your-gameplay-with-boost-cubes-in-snake-io/), [Live Events post](https://snake.io/blog/?p=1846). The blog says each cube "is randomized and costs 3 coins to activate", so these may be bought, not found |
| **Snake Rivals** | Magnet (timed), Magnet Blast (pulls all Food on screen at once), Ghost (small, barely visible, invincible for a few seconds), Fireball (shot at other Snakes to make them smaller; 3 per match) | First-party: App Store listing ("Throw fireballs, magnet all the snake rewards, ghost your worm enemies", [PK store](https://apps.apple.com/pk/app/id1440185894?l=en-gb)). Community: [fan wiki](https://snake-rivals.fandom.com/wiki/Power-ups), [Casual App Gamer](https://thecasualappgamer.com/snake-rivals/) |
| **Worms Zone** | Magnet, 5× Food value, Speed, show where Snakes just died (to find their Remains), wider view | Community: [1001Games](https://www.1001games.com/multiplayer/worms-zone), [CrazyGames](https://www.crazygames.com/game/worms-zone), [guide](https://wormzonemodi.com/power-ups-in-worms-zone/). Guides disagree on colours and on whether there are 4 or 6 kinds |
| **Wormate.io** | Magnet, a burst of Food at once, sharper turning, Speed, zoomed-out view, Food multiplier (2×, 5× or 10×), and a "?" that gives a random kind | Community: [CrazyGames](https://www.crazygames.com/game/wormateio), [igre.games](https://igre.games/en/wormate-io/), [Gamezebo](https://www.gamezebo.com/news/be-a-worm-eat-cakes-wormate-io-is-the-next-slither-io/) |
| **Little Big Snake** | More growth from Food, wider Food pull, wider view, a kind that keeps insect-food from fleeing, and one where **boosting doesn't drain the boost meter** and the Snake is slightly faster | Community: [fan wiki, Snake](https://little-big-snake.fandom.com/wiki/Snake), [fan wiki, Evolution](https://little-big-snake.fandom.com/wiki/Evolution) |
| **Snake Royale** (MiroPets) | Speed, 2× score, a shield that **blocks one collision**, magnet, ghost (pass through other Snakes) | Community, single source: [MiroPets wiki](https://miropets.com/wiki/snake-royale), [MiroPets news](https://miropets.com/newspaper/32) |
| **Slither.io** | None. Only boost | No official statement found; every guide describes only Food and boost ([Daily Dot](https://dailydot.com/?p=121059)). Unverified, but consistent |
| **Curve Fever Pro** | Each kind comes in up to three versions: for yourself, for all opponents, for everyone. Speed, slow, thin (half size), thick (double size), "hole" (float over all lines, leave no trail), and earlier, reverse controls | First-party: [wiki, Pickups](https://wiki.curvefever.pro/pickups), [Steam page](https://store.steampowered.com/app/1133700/Curve_Fever_Pro/) |
| **Pac-Man** | Power Pellet: the hunters become hunted for a while | Community: [Pac-Man wiki](https://pacman.fandom.com/wiki/Power_Pellet) |
| **Super Mario** | Super Star: invincible for a while; in kart games also faster | Community: [Super Mario Wiki](https://mariowiki.com/Superstar) |
| **Mario Kart** | Many items. The relevant pattern: items that **hit other racers** (a shell that hunts the leader; a bolt that shrinks every other racer) | [Wikipedia, Blue shell](https://en.wikipedia.org/wiki/Blue_shell), [Super Mario Wiki, Lightning](https://www.MarioWiki.com/Lightning) |

### Inside the rules versus bending them

Sorted by how each kind would land in our rules ([`docs/spec/v1.md`](../docs/spec/v1.md) §4). "Inside" means it changes a number our rules already have; "bends" means it changes what a rule does for a while. The sort is mine; the games don't use these words.

| Family | Changes what in our terms | Inside or bends | Seen in |
|---|---|---|---|
| **Magnet** (wider Food pull) | `MAGNET_REACH`, which every Snake already has | Inside | Snake.io, Snake Rivals, Worms Zone, Wormate, Little Big Snake, Snake Royale (6 of 6 arena-snake games with Power-ups) |
| **Food value** (2×, 3×, 5×, 10×) | Worth of each piece of Food | Inside | Snake.io, Worms Zone, Wormate, Little Big Snake, Snake Royale |
| **Speed** | `SPEED` or `BOOST_MULT` | Inside | Snake.io, Worms Zone, Wormate, Snake Royale, Curve Fever |
| **Free boost** (boost costs nothing) | The Boost budget stops draining | Inside | Little Big Snake |
| **Instant Food burst** (pull all Food nearby, or a heap at once) | A one-off, no duration | Inside | Snake Rivals, Wormate |
| **Sharper turning** | `TURN` | Inside | Wormate, Worms Zone |
| **Wider view** | Camera zoom | Inside, and changes nothing for Bots | Wormate, Worms Zone, Little Big Snake |
| **Find Remains** (show where Snakes died) | Information only | Inside | Worms Zone |
| **Size** (thinner or thicker body) | Body radius; in Curve Fever also the trail others must avoid | Inside, but it changes how hard others are to avoid | Curve Fever |
| **Invincibility or a shield** | Head-on and body hits stop killing or Biting this Snake, for a time or for one hit | **Bends** | Snake.io (live events), Snake Royale (one hit), Worms Zone (a perk, see section 6), Super Mario |
| **Ghost** (pass through other Snakes) | Body hits and Bounces stop applying | **Bends** | Snake Rivals, Snake Royale, Curve Fever ("hole") |
| **Hit others** (shrink, slow, thicken, reverse controls) | Another Snake's numbers or controls change because of what *this* Snake ate | **Bends**, and acts on others | Snake Rivals (Fireball), Curve Fever (opponent versions), Mario Kart |
| **Hunters become hunted** | Who can hurt whom flips for a while | **Bends** | Pac-Man |

Patterns:

- **The common core is "inside the rules" and helps only the eater:** magnet, Food value, speed. Every arena-snake game with Power-ups has at least two of the three.
- **Rule-bending kinds are fewer and shorter** (section 3). They also cause most of the complaints (section 6).
- **Kinds that act on other Snakes are rare in arena-snake games.** Only Snake Rivals has one (a shot, used with a button). Curve Fever has many, and its forum shows what players think of them.
- **In our rules, Length decides Bite versus Bounce, and Length is not the score.** So a Food-value kind is not only "more points" here: it changes who can Bite whom sooner. Speed is the genre's core way to cut in front of another Snake ([genre survey](genre-rules-survey.md), section 6), so a speed kind can lead to another Snake's death even though it only acts on the eater. **Inference**, not from a source.

## 2. Appearing

| Game | How many, where, how often, how rare | Source |
|---|---|---|
| **Snake Royale** | At most **5** in the Arena at once; a new one about **every 10 seconds** | [MiroPets wiki](https://miropets.com/wiki/snake-royale) (single source) |
| **Snake Rivals** | Glowing orbs on the map; each gives a **random** kind. Before a match the Player chooses which kinds to bring; a Snake **holds one at a time** and fires it with a button | [Fan wiki](https://snake-rivals.fandom.com/wiki/Power-ups), [Casual App Gamer](https://thecasualappgamer.com/snake-rivals/) |
| **Little Big Snake** | Come from popping **green bubbles** in the Arena | [Blog review, 2020](https://xoombs.wordpress.com/2020/09/30/little-big-snake/) |
| **Worms Zone**, **Wormate** | Scattered in the Arena among the Food; no published counts or rates | [1001Games](https://www.1001games.com/multiplayer/worms-zone), [CrazyGames](https://www.crazygames.com/game/wormateio) |
| **Curve Fever Pro** | Appear at random places. Custom matches can switch pickups off and choose which kinds appear | [Wiki, Match settings](https://wiki.curvefever.pro/match-settings) |
| **Mario Kart** | Item boxes on the track; **what you get depends on your place in the race**, with the strongest items going to those at the back | [AV Club](https://www.avclub.com/5-games-totally-ruined-by-rubberbanding-ai), [Cheat Code Central](https://www.cheatcc.com/articles/why-mario-kart-s-rubber-band-ai-feels-rigged-not-just-hard/) |

Patterns:

- **No arena-snake game publishes how rare each kind is** or how long an uneaten one waits before it goes. The one game with published numbers keeps it small: **a handful on the field, a new one every few seconds**.
- **A Power-up looks different from Food:** a glowing orb, a bubble, a potion bottle, a cube. Every game makes it stand out.
- **Random kind per pickup is common** (Snake Rivals, Wormate's "?", Curve Fever). It brings the luck complaints in section 6.
- **Where one appears matters.** A Snake Rivals reviewer says items "spawn right in front of me, not giving me enough time to move, especially at larger sizes" ([App Store reviews](https://apps.apple.com/us/app/snake-rivals-io-snakes-games/id1440185894?see-all=reviews&platform=iphone)). Curve Fever players asked for anti-streak rules ("if the same power up has spawned x amount of times, then it has to spawn a different" one) and complained of too many pickups in quick play ([itch.io comment on a similar game](https://itch.io/post/219979), [Curve Fever forum](https://forum.curvefever.pro/t/remove-pickups-in-quickplay/12324)). Another thread asks "Why so few pickups?" ([forum](https://forum.curvefever.pro/t/why-so-few-pickups/13336)), so the right amount is a tuning question players notice both ways.
- **Weighting by position** (*Mario Kart*) helps whoever is behind. It is effective and widely resented (section 6).

## 3. Lasting

### Durations

| Game | Kind | Lasts | Source |
|---|---|---|---|
| Snake.io | Magnet, Speed, 3× Food | **19 s** each | First-party: [blog](https://snake.io/blog/power-up-your-gameplay-with-boost-cubes-in-snake-io/) |
| Snake.io | Health (grow without eating) | **2 s** | First-party: same post |
| Snake.io | Invincibility + speed (live events) | "a short period", no number | First-party: [blog](https://snake.io/blog/?p=1846) |
| Snake.io | Start-of-match invincibility perk | "a few seconds"; **does not protect against the wall** | First-party: [blog, Start Big](https://snake.io/blog/?p=1883) |
| Snake Rivals | Magnet | **15 s** (fan wiki) or **about 30 s** (older walkthrough) | [Fan wiki](https://snake-rivals.fandom.com/wiki/Power-ups), [WriterParty](https://writerparty.com/party/snake-rivals-walkthrough-cheats-tips-and-strategy-guide/) |
| Snake Rivals | Ghost | "a few seconds" | [Fan wiki](https://snake-rivals.fandom.com/wiki/Power-ups) |
| Snake Royale | Speed / 2× score / shield | **8 s** / **12 s** / **one collision** | [MiroPets news](https://miropets.com/newspaper/32) (single source) |
| Worms Zone | Speed | **5 s** (one guide) | [Guide](https://wormzonemodi.com/power-ups-in-worms-zone/) (unverified) |
| Wormate | All | **10–15 s** (one third-party page) | [Seeles](https://www.seeles.ai/games/action/wormate-io-multiplayer-snake-arena-game) (unverified) |
| Little Big Snake | Its five kinds | **140–230 s** | [Fan wiki, Evolution](https://little-big-snake.fandom.com/wiki/Evolution). Unverified; the same page covers upgrades, so these may be upgraded values |
| Curve Fever Pro | Speed | **3 s** for yourself, **2.5 s** when it hits opponents or everyone | First-party: [wiki](https://wiki.curvefever.pro/pickups) |
| Curve Fever Pro | Slow / thick / hole / thin | **5 s** / **5 s** / **5 s** / **10 s** | First-party: same |
| Super Mario Bros. 3 | Super Star | **about 10 s** | [Super Mario Wiki](https://mariowiki.com/Superstar) |
| Pac-Man | Power Pellet | Gets **shorter each level**, until in late levels it barely lasts at all | [StrategyWiki](https://strategywiki.org/wiki/Super_Pac-Man/Gameplay), [Pac-Man wiki](https://pacman.fandom.com/wiki/Power_Pellet) |
| Mario Kart DS | Shrink-everyone bolt | **Staggered**: the leader stays shrunk longest | [Super Mario Wiki](https://www.MarioWiki.com/Lightning) |

Patterns:

- **Self-only, inside-the-rules kinds last about 8–20 s** in arena-snake games (Little Big Snake is the outlier, if its numbers are right).
- **Rule-bending kinds and kinds that hit others are short:** 2–5 s, "a few seconds", or **one collision**. Curve Fever makes the version that hits opponents shorter than the one for yourself (2.5 s against 3 s).
- **A count instead of a clock** is a pattern of its own: a shield that blocks one hit, three shots per match.
- **Invincibility often has limits:** Snake.io's protects against Snakes but not the wall.
- **Duration as a difficulty knob:** Pac-Man shortens its Power Pellet as levels go on. That maps onto per-Round settings.

### When a second one is eaten

Almost no game documents this. What was found:

| Rule | Seen in | Source |
|---|---|---|
| **Hold one at a time** (stored, fired with a button) | Snake Rivals | [Fan wiki](https://snake-rivals.fandom.com/wiki/Power-ups). Out of scope for us: abilities start on eating |
| **Eating a lesser Power-up extends the active one** | Super Pac-Man | [StrategyWiki](https://strategywiki.org/wiki/Super_Pac-Man/Gameplay) |
| **Eating the same one again resets the timer to full** | Pac-Man (arcade) | **Unverified:** from my knowledge, not a source. Fan-made Pac-Man-like games disagree ([itch.io](https://itch.io/post/9132460)) |
| **Only one active at a time** | Super Mario (in general) | [Critical-Gaming essay](https://critical-gaming.com/blog/2013/1/28/rendering-design-space-pt3.html) |
| **Several different kinds active at once**, shown side by side | Worms Zone (active ones shown together at the top of the screen) | [1001Games](https://www.1001games.com/multiplayer/worms-zone) |

The design writing found names the options without settling them:

- **Refresh** the timer to full, **extend** it by adding time, **stack** the strength up to a cap, **upgrade** to a stronger tier, or **replace** the active kind with the new one ([booster-design guide](https://yukaichou.com/advanced-gamification/booster-design-system-core-drive-power-ups/), [SuperTux discussion](https://github.com/SuperTux/supertux/issues/1318), [developer write-up](https://josephpetitti.com/blog/designing-an-extensible-power-up-system)).
- One developer's reason for stacking: eating the same kind twice "shouldn't feel like a wasted pickup" ([write-up](https://josephpetitti.com/blog/designing-an-extensible-power-up-system)).
- The case against stacking: it makes effects harder to read and counter ([Critical-Gaming](https://critical-gaming.com/blog/2013/1/28/rendering-design-space-pt3.html)).

## 4. Showing

| Way to show it | Seen in | Source |
|---|---|---|
| **The body itself changes:** flashing colours | Super Mario (Super Star) | [Super Mario Wiki](https://mariowiki.com/Superstar) |
| **The body itself changes:** small and barely visible | Snake Rivals (Ghost) | [Casual App Gamer](https://thecasualappgamer.com/snake-rivals/) |
| **The body itself changes:** half or double thickness, or no trail | Curve Fever (thin, thick, hole) | [Wiki](https://wiki.curvefever.pro/pickups) |
| **The *affected* side changes look:** the hunters turn a different colour while they can be eaten | Pac-Man | [Pac-Man wiki](https://pacman.fandom.com/wiki/Power_Pellet) |
| **Warning before the end:** the changed look **flashes** (white, about five times; fewer when the time is short) | Pac-Man | [Pac-Man wiki](https://pacman.fandom.com/wiki/Power_Pellet) |
| **Warning before the end:** the music **speeds up** | Super Mario (Super Star) | [Super Mario Wiki, Invincibility BGM](https://mariowiki.com/Invincibility_BGM) |
| **Who it affects, coded in the Arena:** green circle for yourself, orange diamond for all opponents, blue hexagon for everyone | Curve Fever Pro | First-party: [wiki](https://wiki.curvefever.pro/pickups) |
| **Icons in a strip** at the top of the screen | Worms Zone | [1001Games](https://www.1001games.com/multiplayer/worms-zone), [guide](https://wormzonemodi.com/power-ups-in-worms-zone/) |

Patterns:

- **The classics put the signal on the character, not in a corner.** The player is looking at their character, so that's where it reads.
- **"About to end" is its own signal:** flashing, flicker, faster pulse, faster music. A design write-up recommends exactly this for showing "expiring" without text ([Charios](https://charios.com/blog/deckbuilder-status-icon-animation)), and the general convention is a timer, a fading effect, or a motif ([TV Tropes, Timed Power-Up](https://tvtropes.org/pmwiki/pmwiki.php/Main/TimedPowerUp)).
- **Colour and shape together** tell who a pickup affects before anyone eats it (Curve Fever). Shape helps colour-blind players and small screens. **Inference.**
- **Icons alone can confuse.** A Wormate player review says one icon "seems to do absolutely nothing!" (search excerpt; the page it came from could not be pinned down, so unverified). A reviewer of another game asks for "a timer so you could see" and "an indicator to see when they are active" ([search excerpt](https://shiftactive.itch.io/dietsurvivor/devlog/957294/you-can-now-see-how-long-your-power-ups-last-)).
- **Other Snakes need to see it too.** Pac-Man shows the change on the side that's now in danger. A Snake that can't be hurt, or can pass through others, is only fair if everyone can tell. **Inference**, matching the map's preference that a rule-bending ability shows clearly on the Snake.

## 5. Who uses them

- **No arena-snake game found documents whether its Bots use Power-ups.** Snake.io and Slither.io have offline modes against computer-steered Snakes, but no source describes their Power-up behaviour ([search summaries](https://expertbeacon.com/what-is-slither-io-ai-mode/), [WeGotThisCovered](https://wegotthiscovered.com/?p=1521872)). Snake Rivals' store listing and wiki say nothing about Bots and Power-ups. Small indie snake games often have their Bots chase Food and Power-ups alike ([itch.io](https://itch.io/post/17570505)). **Unverified** for the main games.
- **Curve Fever Pro** is online-only against people; no bots found ([RAWG](https://rawg.io/games/curve-fever), [Steam](https://store.steampowered.com/app/1133700/Curve_Fever_Pro/)).
- **Mario Kart's computer racers do use items.** Nintendo hasn't explained how. What players say about it ([Kotaku](https://kotaku.com/either-im-paranoid-or-mario-kart-8-deluxes-ai-is-cheati-1795819005), [Cheat Code Central](https://www.cheatcc.com/articles/why-mario-kart-s-rubber-band-ai-feels-rigged-not-just-hard/)):
  - Players suspect the computer racers **get luckier items** ("the more petty the AI gets and the luckier it seems to get with items"). Nintendo didn't answer Kotaku on whether item odds help them.
  - Players feel computer racers **gang up on the human**, and rarely notice when they hit each other.
  - Item odds weighted by position, plus computer racers that speed up when behind ("rubber-banding"), feel "rigged, not just hard".
  - A later update to *Mario Kart World* made its computer racers easier ([VGC](https://www.videogameschronicle.com/news/mario-kart-worlds-latest-update-makes-cpu-opponents-easier/)).
- **Connection to our evidence:** players already suspect Bots in arena-snake games of speeding into them ([player reviews](player-reviews.md), section 3). *Mario Kart* shows the same suspicion attaching to items. Visible, equal rules for Bots are what the earlier research recommended; the map has already decided Bots get the same abilities as the Player.

## 6. What players say

**Kids and casual players:** almost no evidence speaks for them directly. The closest is Common Sense Media on *Mario Kart*, rated for ages 6+, and store reviews of 4+ games. Forum posts (Curve Fever) come from keen adult players. Weigh accordingly.

### Fun

- **Power-ups that help you are liked.** A Snake Rivals reviewer praised the Power-ups while complaining about where they appeared ([App Store](https://apps.apple.com/us/app/snake-rivals-io-snakes-games/id1440185894?see-all=reviews&platform=iphone)). A Curve Fever player who wanted pickups gone from quick play still named the ones they like: speed for yourself, slowing others, thin for yourself, and a jump ([forum](https://forum.curvefever.pro/t/remove-pickups-in-quickplay/12324)).
- **Even the most hated item is part of the fun.** Kotaku called *Mario Kart*'s leader-hunting shell "the most despised, and best, item" in the series ([Wikipedia](https://en.wikipedia.org/wiki/Blue_shell)). Its director said that racing without it "feels like something's missing", and also "as far as possible we want to avoid those feelings of frustration" ([Nintendo Life](https://www.nintendolife.com/news/2017/07/yabuki-san_says_the_mario_kart_blue_shell_is_like_life_-_necessary_but_not_always_fair), [Game Developer](https://www.gamedeveloper.com/design/-sometimes-life-isn-t-fair-i-mario-kart-i-director-defends-blue-shell-game-design)).

### Unfair or confusing

| Complaint | Evidence |
|---|---|
| **Killed because of someone else's Power-up** | Curve Fever: someone "grabs the thick and speed (orange ones) and made me die"; the thread is titled "Pickups (Are Awful)" ([forum](https://forum.curvefever.pro/t/pickups-are-awful/12312)). *Mario Kart*: Common Sense (ages 6+) names "running perfect races only to be struck down at the finish by a random blue shell" as the series' remaining problem ([CSM, Mario Kart 8](https://www.commonsensemedia.org/game-reviews/mario-kart-8)); kids reviewing *Mario Kart Wii* find online play "frustrating due to unbalanced items" ([CSM](https://www.commonsensemedia.org/game-reviews/mario-kart-wii)). Critics call the shrink-everyone bolt "one of the most disruptive items" ([Screen Rant](https://screenrant.com/mario-kart-most-annoying-items-ranked/)) |
| **Reversed controls** | Curve Fever's developers **disabled the reverse-controls pickup** in a 2020 update; a player said they "enjoyed the game more now reverse is gone" ([update notes](https://forum.curvefever.pro/t/curve-fever-pro-update-notes-09-04-2020-2-0-8/11287)) |
| **A protected Snake running over you** | Worms Zone: "some players have a shield and can run completely over you", called unfair ([Google Play](https://play.google.com/store/apps/details/Worms_Zone_io_Hungry_Snake?id=com.wildspike.wormszone&hl=en_ZA)). There the shield was an event perk, not an Arena pickup, so part of the complaint is about it not being equal |
| **Luck decides** | "It's a matter of luck which ones you get, which seems unfair and a bit nonsensical"; requests for anti-streak rules ([itch.io](https://itch.io/post/219979)). Same argument in other games with random pickups ([Zwift forum](https://forums.zwift.com/t/power-up-gripe/655000)) |
| **Appears where you can't avoid it** | Snake Rivals: items "spawn right in front of me… especially at larger sizes" ([App Store](https://apps.apple.com/us/app/snake-rivals-io-snakes-games/id1440185894?see-all=reviews&platform=iphone)) |
| **An ability that fails when it matters** | Snake Rivals: "power ups work when they want"; the ghost sometimes fails when a Snake is about to collide ([Google Play](https://play.google.com/store/apps/details?id=com.supersolid.snake&hl=en_IN&gl=PE)) |
| **Can't tell what an icon does** | Wormate: one icon "seems to do absolutely nothing!" (player review, search excerpt; source page unverified) |
| **Too many at once** | Curve Fever quick play had too many pickups appearing; the developer promised a fix ([forum](https://forum.curvefever.pro/t/remove-pickups-in-quickplay/12324)) |
| **Bought, not found** | Covered in [player reviews](player-reviews.md), section 5. Not repeated here |

Patterns:

- **The complaints aren't about Power-ups that help the eater.** They are about **effects landing on someone who didn't choose them**: an opponent's pickup, a shot, a protected Snake ploughing through, reversed controls.
- **Losing control of your own steering is the worst-received effect** found (reverse controls removed).
- **A death has to have a cause the player can see.** Unclear icons, abilities that fail silently, and items appearing in your path all read as the game cheating.
- **Kids' reviews mention items and fairness in kart games, not Power-ups in arena-snake games.** There is no kid-specific evidence on arena-snake Power-ups. The playtest on the map is where it will come from.

## What this means for choosing the starter set

Patterns and trade-offs for *Choose the starter set*. The decision is the owner's.

- **Starting from the genre's common core** (magnet, Food value, speed) would make the starter set feel familiar, and all three stay inside our rules. The trade-off: we already have a magnet and a Boost, so a magnet or speed kind would be "more of something the Snake already does". That's easy to read, but it may not feel special enough without a clear look. Little Big Snake's "boost costs nothing" kind fits our Boost budget directly.
- **A Food-value kind behaves differently here.** Length decides Bite versus Bounce, so growing faster also means Biting sooner. It speeds up the Round and may interact with Target Times and the Bot Length limit.
- **A rule-bending kind (invincible, ghost)** is the most exciting in the classics and the one that most needs a look on the Snake. The genre keeps these short (2–5 s or one hit) and limited (Snake.io's doesn't cover the wall). Under our rules, the questions it raises are: does it Bite while invincible, or only escape; and what happens when its time runs out with its head inside another Snake.
- **Kinds that act on other Snakes** cause the clearest "unfair death" complaints found. The genre's arena-snake games almost never have them. Reversed controls were removed from the one game that had them.
- **Any kind can cause another Snake's death indirectly.** A fast or protected Snake cuts in front of others. With Bots getting the same abilities, the death a kid can't explain is the one to watch for in the playtest. The genre's tools for that: the ability shows on the Snake, the look flashes before it ends, and short durations for anything that bends a rule.
- **Showing without words has strong precedents:** change the body itself, flash or speed up before the end, and code kinds by colour and shape in the Arena. An icon in the top strip alone confused players in at least one game.
- **A second pickup needs a rule picked up front.** Refreshing the timer is the simplest for a child to predict. Stacking or extending rewards finding a second one but makes the end harder to see.
- **Appearing:** few at a time, never right in front of a Snake's head, and some protection against long streaks of the same kind are the pattern players ask for. Duration and spawn rate as per-Round settings follows Pac-Man's lead.

## Open questions this survey could not settle

- How rare each kind is, and how long an uneaten Power-up waits, in any arena-snake game. None publishes it.
- Whether any arena-snake game's Bots go after or use Power-ups, and how.
- What the main arena-snake games do when a second Power-up is eaten.
- How Snake.io, Worms Zone and Wormate show an active Power-up and its time left, beyond Worms Zone's icons at the top of the screen.
- Anything from kids specifically about Power-ups in arena-snake games.

Re-running with direct page access (the game sites, their wikis, store reviews and forums) would firm up the community-sourced rows. Hands-on play of Snake.io, Worms Zone and Wormate would answer the open questions on showing, second pickups and Bots.
