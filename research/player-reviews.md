# Player reviews of existing arena-snake games

Research for ticket "Player reviews of existing arena-snake games" (djspoons/snakes issue 3). Question: what do players, especially kids and their parents, love and complain about in existing arena-snake games, and what does that mean for our game's options?

Games covered: **slither.io** (Lowtech Studios, 2016), **Snake.io** (Kooapps, plus its ad-free Netflix edition), **Snake Rivals**, **Little Big Snake**, **Worms Zone .io** and **wormate.io**. Terms follow [`CONTEXT.md`](../CONTEXT.md): Arena, Snake, Player, Bot.

## How this was gathered, and how far to trust it

- **Direct page fetches were blocked** in this session (`commonsensemedia.org`, `apps.apple.com` and `pocketgamer.com` were outside the allowed network domains). Every finding below comes from **web-search excerpts** of those pages, not a full read. Quotes are as the search engine reported them. To verify, allow those hosts and re-read the cited pages.
- App-store reviews are self-selected and cover many versions from 2016 to 2025. Treat them as a list of recurring complaints, not as measurements.
- Common Sense Media's slither.io review dates from 2016. It is still the only expert parent review in the genre I could find. There is no Common Sense review for Snake.io, Little Big Snake, Worms Zone or wormate.io.
- Parental-control vendors (Bark, FlashGet) sell a product related to the concern, so their claims are marked as such.
- Lines marked **Inference** are my reasoning from the evidence. No source states them directly.

## TL;DR

1. **The core loop is what people love:** steer, eat, grow, overtake others, with simple controls. Kids call it "fun and addictive", playable "for hours" ([CSM kid reviews](https://www.commonsensemedia.org/app-reviews/slitherio/user-reviews/child)). Nothing beyond that loop is needed for it to be fun.
2. **The top complaints have nothing to do with the core design.** In order: **ads**, especially after every death; **lag**; **strangers' offensive usernames**; **pay-to-win** in the more monetised titles. Our design avoids all four by default: no ads, local Bots only, no usernames, no purchases.
3. **The parent expert's own fix is our design.** Common Sense suggests "creating an option for kids to play offline against the app (not real people)" would make slither.io more kid-friendly ([CSM](https://www.commonsensemedia.org/app-reviews/slitherio)).
4. **Unfair deaths matter.** That covers deaths caused by lag, inaccurate hitboxes, and Bots that seem to speed up and steer into you. One mistake can wipe out a long run.
5. **Touch controls split three ways.** Drag-to-steer is praised as simple and needs no on-screen buttons. Its known cost is that **the finger covers part of the screen**. Joysticks are more precise, but players complain about where they sit, and left-handed players want them mirrored.

## What players love

| What people praise | Evidence | Meaning for us |
|---|---|---|
| Simple, instantly understood loop | Kids praise "intuitive controls and cute design" ([CSM kids](https://www.commonsensemedia.org/app-reviews/slitherio/user-reviews/child)); "simple controls and addictive gameplay" ([Snake.io, Google Play](https://play.google.com/store/apps/eventdetails/4832286011193983810)) | Matches our "no text needed for steer, eat, grow, die" rule. |
| Getting big and overtaking others | A visible scoreboard lets "you can visibly overtake other players, which adds to the fun" ([CrazyGames Snake.io](https://crazygames.com/game/snake-io)) | A visible ranking against Bots, such as a length ranking, gives the same feeling. No network needed. |
| Size isn't everything: small Snakes can kill big ones | A small Snake can coil round a bigger, slower-turning one and trap it ([Gamezebo](https://www.gamezebo.com/play/slither-io-proves-size-doesnt-always-matter/)) | Comeback drama is part of the fun. See the tension with "losing everything" below. |
| Speed and handling | PocketGamer prefers Snake.io's handling: "far greater precision", "a much faster experience", "feels and handles a lot nicer" than slither.io ([PocketGamer](https://www.pocketgamer.com/slither-io/slither-io-vs-snake-io-which-is-the-best-game)). Another PocketGamer piece calls slither.io "slow"/"sluggish" next to Agar.io ([PocketGamer](https://www.pocketgamer.com/slither-io/7-reasons-why-slither-io-sucks)) | Responsive turning and a lively base speed matter more than visuals. |
| Looks and skins | slither.io praised for "glowing orbs, 3D snake models" ([PocketGamer](https://www.pocketgamer.com/slither-io/slither-io-vs-snake-io-which-is-the-best-game)); wormate.io players ask for more skins and custom skin design ([wormate.io App Store](https://apps.apple.com/gb/app/wormate-io/id1135523852)); Snake.io unlocks skins through achievements and streaks ([CrazyGames](https://crazygames.com/game/snake-io)) | Customisation is out of scope for v1 but is clearly a draw. It confirms the "fast follow" plan. |
| No chat | Bark and Common Sense both note no chat in slither.io/Snake.io ([Bark](https://www.bark.us/app-overview/snake-io/), [CSM](https://www.commonsensemedia.org/app-reviews/slitherio)) | Parents treat "no chat" as a safety plus. Ours has no other people at all. |

## What players and parents complain about

### 1. Ads, the number-one complaint

- **Snake.io:** "whenever you die you get an ad instantly, and after that it asks you to watch another ad to revive". Ads "every time you respawn or game ends", some "1-2 min long" ([Snake.io App Store reviews, iPad](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad)). "If there weren't ads, I'd give a 5" ([Grand Screen](https://grand-screen.com/games/snake-io-fun-snake-io-games/reviews/)).
- **Kid-specific:** one Snake.io reviewer points out that kids "who borrow the parents' iPhone or iPad" can't buy "No Ads", so they get the worst version ([App Store, iPad](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad)).
- **slither.io:** ads "that sometimes don't close even after they end" ([slither.io App Store](https://apps.apple.com/nz/app/slither-io/id1091944550)). Common Sense notes ads appear when Snakes collide ([CSM](https://www.commonsensemedia.org/app-reviews/slitherio)).
- **wormate.io:** a 53% aggregate user score, with ads "after nearly every round". Tapping the close cross sends one reviewer to an install page instead ([Gamebrain](https://gamebrain.co/game/wormate-io), [App Store](https://apps.apple.com/gb/app/wormate-io/id1135523852)).
- **Worms Zone:** "ads freeze and you lose all progress" ([Google Play](https://play.google.com/store/apps/eventdetails/4828864302761796559)).
- **Proof by contrast:** the **ad-free Netflix edition of Snake.io** gets reviews headlined "Amazing with NO ADS" and "No ads whatsoever, and challenging enough to be interesting" ([Snake.io NETFLIX, App Store](https://apps.apple.com/us/app/snake-io-netflix/id6462355709), [Gamebrain](https://gamebrain.co/game/snake-io-netflix)).

**Option:** no ads at all. **Inference:** the moment right after death is where these games put their ads and "watch to revive" prompts, so that moment carries the most frustration. Our version of that moment should be a one-tap, instant restart.

### 2. Lag and stutter

- Common Sense's headline problem for slither.io is "significant lag". Parents also mention slow loads ([CSM](https://www.commonsensemedia.org/app-reviews/slitherio)).
- slither.io App Store reviews say the game lags "on nearly all devices", and online mode "jerks around". One player died "circling some people when it lagged". An iPad Pro owner says it "doesn't lag that much" there, so the lag depends on the device ([slither.io App Store](https://apps.apple.com/ae/app/slither-io/id1091944550)).
- "It totally sucks when you're about to beat your high score and you die because of that rotten lag" ([PocketGamer](https://www.pocketgamer.com/slither-io/7-reasons-why-slither-io-sucks)). There are two kinds of lag, graphical and server ([GameSkinny](https://www.gameskinny.com/p1gf3/slitherio-guide-to-snake-murder-when-the-lags-got-you-down)).
- Lag after updates is also reported for Snake Rivals ([Snake Rivals listing](https://apps.apple.com/ae/app/id1440185894?l=en-gb)).

**Option:** with local Bots there is no server lag. The only lag left is graphical, so frame rate on older iPads matters. **Inference:** this is a budget for the Arena open question. Cap the number of Snakes, body segments and food so frame rate holds on a modest iPad.

### 3. Unfair-feeling deaths

- **Bots that seem to cheat:** slither.io reviewers call the AI Snakes unfairly strong: "keep on going faster and making me hit them which leads me to dying" ([slither.io App Store](https://apps.apple.com/ae/app/slither-io/id1091944550)). In another snake game, an itch.io reviewer says the easy setting was trivially easy, normal was effectively impossible, and "the game literally does everything to make you lose and make the bot win" ([itch.io](https://itch.io/post/6099748)).
- **Hitboxes:** "the hit boxes for the snake aren't always accurate, especially when you get really, really big" ([Snake.io App Store, iPad](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad)).
- **Losing everything at once:** in slither.io a dead Snake turns into food. One mistake ends a long run, and big deaths set off feeding frenzies and chains of further deaths. Big Snakes turn more slowly and are easier to trap ([search summary of slither.io strategy guides](https://slitherio-archive.fandom.com/wiki/Strategies?oldid=1353), [Gamezebo](https://www.gamezebo.com/play/slither-io-proves-size-doesnt-always-matter/)).
- **Ganking by experts:** wormate.io players complain about "so many sweaty players" and ask for a beginner lobby ([wormate.io App Store](https://apps.apple.com/gb/app/wormate-io/id1135523852)). A Snake.io reviewer finds it "a bit competitive to casual players" ([Snake.io listing](https://apps.apple.com/uz/app/id1104692136)).

**Options:**
- **Bots should obey the Player's rules.** No hidden speed boosts and no perfect aim. A Bot that visibly speeds up into you reads as cheating. **Inference:** a Bot needs a reason a child can see, such as a glow while it boosts, and some built-in clumsiness so it makes mistakes.
- **Forgiving collisions.** Make the Player's hit area slightly *smaller* than the drawn head, and others' bodies slightly smaller than drawn. Near-misses then feel like near-misses. This answers the hitbox complaint.
- **Start Bot difficulty low and ramp it, not spike it.** The itch.io "easy is trivial, normal is impossible" complaint shows the risk of a step change. Scaling Bot skill gradually with the Player's length or time alive fits the map's "progressive difficulty, no picker" decision.
- **Soften losing everything.** Show a best-length marker and an instant restart. **Inference:** cushions such as a brief spawn shield, or not putting big Bots near the Player at the start, avoid the "sweaty lobby" feeling without a beginner mode.

### 4. Strangers, usernames and privacy

- Common Sense found "some profanity and a sexually explicit username" and rates slither.io **10+** because of it. Its summary: "hungry snakes in simple game with ads, racy usernames". It gave a privacy **"Fail"** ([CSM](https://www.commonsensemedia.org/app-reviews/slitherio)). Kid reviewers rate it 8+ but share the worry about "inappropriate ads and harmful user-generated content" ([CSM kids](https://www.commonsensemedia.org/app-reviews/slitherio/user-reviews/child)).
- A 2024 JTA piece reports antisemitic usernames in slither.io ([JTA](https://www.jta.org/2024/03/28/culture/slither-io-my-favorite-online-video-game-is-letting-antisemitism-spoil-the-fun)). The Australian Council on Children and the Media also rates it 10+ because players face whoever is online ([ACCM](https://childrenandmedia.org.au/app-reviews/apps/slither.io)).
- Common Sense's suggested fix: "an option for kids to play offline against the app (not real people) or limit play to friends only" ([CSM](https://www.commonsensemedia.org/app-reviews/slitherio)).

**Option:** Bots only, with no names or with names we choose, and no data collection. That removes the single reason the leading expert reviewer gives for raising the age rating.

### 5. Pay-to-win and purchase pressure

- **Little Big Snake:** reviews say "pay-to-win elements dominate, with heavily overpowered pets and VIP advantages". The game shows two or more ads per round to players without a subscription. VIP costs $19.99/yr ([Gamebrain summary](https://gamebrain.co/game/little-big-snake-slither-game), [App Store](https://apps.apple.com/app/little-big-snake/id1441412472)).
- **Snake Rivals:** a reviewer says paying players "run around wrecking things" so free players can't grow. Another says the game is "based around using power-ups, so it's definitely worth buying some" ([Snake Rivals listings](https://apps.apple.com/ae/app/id1440185894?l=en-gb)).
- **Worms Zone:** a complaint about players with shields having an unfair advantage ([Google Play](https://play.google.com/store/apps/eventdetails/4828864302761796559)).
- **wormate.io** counts as the better case. Reviewers say purchases go to skins, and you don't have to pay to advance ([App Store](https://apps.apple.com/gb/app/wormate-io/id1135523852)).
- Parent guides warn kids can buy skins or ad removal "on accident". Note: FlashGet and Bark are vendors ([FlashGet](https://parental-control.flashget.com/slither-io-game), [Bark](https://www.bark.us/app-overview/slither-io/)).

**Option:** no purchases. **Inference:** if power-ups are ever added, they should be found in the Arena and available to every Snake equally, Bots included. That keeps them from becoming the "overpowered pets" pattern.

### 6. Endless play and time limits

- Common Sense and kid reviewers stress "addictive" and "for hours". Screenwise says it isn't harmful like predatory-monetisation games, but it is designed for "just one more game" ([Screenwise](https://screenwiseapp.com/media/slither-io-game)). Bark flags overuse for Snake.io ([Bark](https://www.bark.us/app-overview/snake-io/)). Several parent guides recommend time limits ([search summary](https://www.commonsensemedia.org/app-reviews/slitherio)).

**Inference:** rounds have no natural end in these games, which is what makes them hard to put down. That is a parent pain point. It is worth considering a natural stopping point, such as rounds that end when the Player dies, with a clear "you got to length N" screen. Avoid auto-restart.

## Touch, iPad and controls

slither.io's mobile app has offered three schemes since 2016: **Classic** (drag/touch to steer, like the browser mouse version), **Arrow** (an invisible joystick on the left), and **Joystick** (a visible small grey stick bottom-corner plus a boost button) ([PhoneArena](https://www.phonearena.com/news/Slither.io-app-gets-big-update-you-can-now-play-against-AI-plus-new-joystick-controls_id81799), [PocketGamer](https://www.pocketgamer.com/slither-io/which-control-scheme-is-the-best-in-slither-io), [148Apps](https://www.148apps.com/news/which-of-the-three-slitherio-control-schemes-is-best/)).

| Finding | Source | Option for our drag steering |
|---|---|---|
| Drag-to-steer needs no on-screen controls and feels closest to the original | [PocketGamer](https://www.pocketgamer.com/slither-io/which-control-scheme-is-the-best-in-slither-io) | Supports our choice of drag. |
| With drag, "your finger will get you into trouble more often than not on smaller phones"; your finger "tends to traverse the entirety of the screen" | [PocketGamer](https://www.pocketgamer.com/slither-io/which-control-scheme-is-the-best-in-slither-io) | iPads have more room than phones, but a child's hand still covers part of the screen. **Inference:** use *relative* drag, where the Snake heads the way the finger moves from where it first touched, rather than "go to my finger". Then the child can steer from a corner without covering the Snake. |
| Touch controls turn tighter on mobile, "but you lose crucial visibility" | [GameSkinny](https://www.gameskinny.com/yedrt/slitherio-classic-snake-on-steroids-review) | Same occlusion issue. Keep the camera centred on the Player's head, with some lead in the direction of travel. |
| Joystick is "the most precise… if also the ugliest" | [PocketGamer](https://www.pocketgamer.com/slither-io/which-control-scheme-is-the-best-in-slither-io) | A floating stick that appears wherever the finger lands combines precision with no fixed placement. |
| Fixed joystick "placed in the most side of the screen… very hard to use"; "arrow control became harder to use on my iPad" after an update | [slither.io App Store](https://apps.apple.com/ae/app/slither-io/id1091944550) | Avoid fixed control positions. Let any spot on the screen be the control. |
| "I'd really love it if I had the option to move the joystick to my right thumb and have the boost on the left"; controls "a little touchy" | [Snake.io App Store, iPad](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad) | Handedness matters. Drag-anywhere is naturally ambidextrous. If a boost is added, a second-finger tap anywhere avoids a fixed button. Turning should be smoothed so it isn't twitchy. |
| Declining a revive "will glitch out and boot me out of the app" on iPad | [Snake.io App Store, iPad](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad) | Keep post-death screens trivial. |
| Browser games on iPad: players report iPad Safari "rules" making games hard (e.g. pinch-zoom, touch quirks); developers report needing `touch-action` CSS and hitting Safari touch bugs | [itch.io](https://itch.io/post/15181846), [three.js forum](https://discourse.threejs.org/t/iphone-safari-touch-events-issue/54328/11) | Anecdotal, and not about these games specifically. Accidental zoom, scroll or text selection mid-drag is the risk. This belongs to the *iPad Safari web-app limits* ticket. |

## Notes specific to younger kids

- **The age ratings are driven by strangers and ads, not by violence or difficulty.** Common Sense rates slither.io 10+ and kids rate it 8+ ([CSM](https://www.commonsensemedia.org/app-reviews/slitherio), [CSM kids](https://www.commonsensemedia.org/app-reviews/slitherio/user-reviews/child)). Store ratings are 4+ for Snake.io, Snake Rivals, Worms Zone and wormate.io. Netflix's Snake.io is 9+ and blocked from Kids profiles ([Netflix help](https://help.netflix.com/node/134293)). Snake death itself isn't flagged as upsetting by any reviewer I found. One parent blogger calls slither.io simple and free of gruesome content ([Have Sippy Will Travel](https://havesippywilltravel.com/2016/04/simple-safe-multiplayer-slither-io.html)).
- **Young players get pushed into ads and purchases.** They can't buy "No Ads", and parent guides warn about accidental purchases ([App Store review](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad), [FlashGet](https://parental-control.flashget.com/slither-io-game)). **Inference:** close buttons that redirect to an install page are a trap aimed at small fingers. Our UI should have no tappable areas that lead outside the game.
- **The game can feel too competitive.** "Easy once you get the hang of it but hard at first", and "a good fit for kids" ([Snake.io reviews via search summary](https://grand-screen.com/games/snake-io-fun-snake-io-games/reviews/)). Casual players feel outclassed ([Snake.io listing](https://apps.apple.com/uz/app/id1104692136), [wormate.io](https://apps.apple.com/gb/app/wormate-io/id1135523852)). **Inference:** the first minute should be very forgiving, with slow, sparse Bots, so a young kid learns steer/eat/grow before meeting real danger.
- **Reading isn't needed to play these games.** Reviewers describe the core loop as instantly understood. The main text in them is strangers' usernames, which is exactly the problem source. Even toddlers are mentioned as players ([Snake.io App Store](https://apps.apple.com/us/app/snake-io-fun-online-snake/id1104692136?see-all=reviews&platform=ipad)).
- **There was no evidence specific to younger kids** on control precision or frustration tolerance. The only parent reviews in the genre are on Common Sense, about slither.io, and mostly from parents of older kids. Our own playtests will be the real evidence.

## Summary: complaints and how our game can avoid them

| Players hate… | Games that avoid it / our option |
|---|---|
| Ads after every death, "watch to revive" | Netflix Snake.io (no ads) is praised for exactly this. Ours: no ads, instant one-tap restart. |
| Lag deaths | Local Bots remove server lag. Ours: keep frame rate high on older iPads by capping Snake, segment and food counts. |
| Offensive usernames, strangers | Common Sense's own suggestion: offline against Bots. Ours: Bots only, no free-text names. |
| Pay-to-win pets, VIP, shields | wormate.io keeps purchases cosmetic. Ours: no purchases. Any power-ups are found in the Arena and fair to all. |
| Bots that seem to cheat or speed into you | Ours: Bots follow the Player's rules. Boosts are visible. Bots are deliberately imperfect. |
| Inaccurate hitboxes | Ours: forgiving hit areas, slightly smaller than drawn. |
| Difficulty jumps ("easy trivial, normal impossible") and "sweaty" lobbies | Ours: gradual Bot skill ramp tied to progress. A gentle first minute. |
| Fixed, badly placed joystick; no left-hand option | Ours: drag anywhere, relative to where the finger touched. Ambidextrous by default. |
| Finger covering the action | Ours: relative drag, so you can steer from anywhere. Camera centred with a lead ahead of the head. |
| Endless "one more game" | Ours: a clear end-of-round screen, no auto-restart. |

## Open questions this raises

- Should death turn the Player's body into food that Bots eat? It is the most dramatic moment, and also the most "I lost everything" moment. That is a design choice for the grilling of core mechanics.
- Boost: every major title has one, and it is the source of "Bots speeding into me" complaints. Do we want it in v1? If so, how does a child trigger it with drag-only controls?
- Should Bots have names at all? Names add personality and give a ranking something to show, but they are text.
