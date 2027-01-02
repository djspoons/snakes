# Snakes

An original browser game in the arena-snake genre, made for kids to play on an iPad without installing anything.

## Language

**Arena**:
The single bounded playfield where all snakes move, eat and collide.
_Avoid_: Map, level, world, board

**Snake**:
Any moving body in the Arena, whether a person or the computer steers it.
_Avoid_: Worm, player (when you mean the body)

**Player**:
The child playing, who steers exactly one Snake by dragging, with either **Steering**.
_Avoid_: User, human snake

**Bot**:
A Snake the computer steers. In this effort, every Snake other than the Player's is a Bot.
_Avoid_: AI, NPC, enemy, opponent

**Bot skill**:
How well a Bot plays, one of five levels: **Passive**, **Easy**, **Medium**, **Good** or **Expert**. Each Bot has one, set by its Round's mix. Every level follows the Player's rules in everything the Player can see and feel (steering, Boost, collisions, Bites); higher levels only see, decide and aim better. The one hidden difference is the **Bot Length limit**.
_Avoid_: Difficulty (that belongs to a Round), AI level, smartness

**Bot Length limit**:
The Length a Bot can approach but never reach in a Round: a fixed share of the Round's Goal Length, so that no Bot is longer than the Goal when the Player clears. A Special Round has no Goal Length, so a hidden number takes its place. A Bot's growth slows the closer it gets (each piece of Food or Remains adds its value × (1 − Length / limit)), and near the limit the Bot is full and stops going after Food. The Player has no limit.
_Avoid_: Cap, max size, Bot ceiling

**Length**:
How long a Snake is. A Snake grows by eating Food and shrinks only by being Bitten. Length is not the Score, though the Length gained in a Round earns its points.
_Avoid_: Size, mass, score

**Slither**:
The side-to-side wave drawn along a Snake's body behind its neck, while the head and neck point straight where it's going. It's drawn only: collisions use the trail.
_Avoid_: Wiggle, wave (alone), undulation

**Skin**:
How a Snake looks: the Parts it is made of and the patterns and colors painted on them (its back pattern, its belly pattern, its head pattern). Every Skin has a head and a body, and picks its other Parts (snout, eyes, teeth, nose, ears and so on) from the Parts library. Every Snake wears exactly one Skin. A Skin can set all of a Snake's colors, as **Tiger**, **Wolf**, **Cute**, **Eagle**, **Hummingbird** and **Mountain Kingsnake** do, or take the Snake's own color, as **Plain** does. Plain is worn by every Snake; the others are hidden from Players and shown only by a testing aid. A Skin never names a Seam. A Skin isn't a Charm, though both can be shared by link.
_Avoid_: Costume, outfit, theme (a theme would change the whole game), look (alone)

**Pattern piece**:
A patch of a Skin's pattern that hangs together, whatever its colors: a stripe, a scale, or a heart with its outline. Patches that touch are one Pattern piece. The plain collar behind the head cuts off whatever Pattern piece reaches under it, all but a stripe down the whole body.
_Avoid_: Mark, spot, blotch, piece (alone, where it could mean Food)

**Part**:
One piece of a Snake's model. The head (an upper head over a lower jaw) and the body are on every Snake; every other Part (a snout or beak, eyes, teeth, a nose, ears, a crest, a hat, a tail end, a Part on the back) comes from the Parts library, and none of them changes play. A **fixed** Part keeps its place and shape on the head in every pose, though it may turn on a joint of its own (an eye looking, a wing flapping); eyes, teeth, a nose, ears and a crest are fixed. The head and body aren't: the mouth opens and the body bends.
_Avoid_: Fixture, add-on, accessory, attachment, component

**Tail end**:
A Part lying flat on the floor behind the tail's tip, such as Cute's heart or Shark's flukes. It is rigid and fixed to the tip, and turns to point the way the tail points. A Skin picks at most one; without one, the tail tapers to a point.
_Avoid_: tail tip (that is the end of the body itself), tail fin, tail piece

**Part on the back**:
A Part standing up on the spine just behind the head, such as Shark's fin or Fire's spikes. It bends with the body, keeps to the stretch the body never crosses in ordinary play, and folds flat where the body passes over it all the same. A Skin picks at most one.
_Avoid_: back part (in prose), dorsal (alone), fixture, crest (that is on the head)

**Parts library**:
The shared set of Parts a Skin picks from by name. Each Part is checked once against the rules for how parts move, so a Skin that only picks from the library needs no such check.
_Avoid_: Skin library (it holds Parts, not Skins), parts bin, asset pack

**Seam**:
A line where two parts of one Snake are joined, such as the head and neck, the mouth line, or an ear on the head. A **fixed** Seam (every Seam of a fixed Part is one) never moves on either part; a **sliding** Seam may move over a part, as the head's back rim moves over the neck when the head turns. Seams belong to the model, never to a Skin.
_Avoid_: Join, joint (a joint is what a fixed Part turns on), edge (an edge is any line where color or shading jumps)

**Seam list**:
The record, made by checking the model in motion, of every Seam: its two parts, whether it is fixed or sliding, and for a sliding Seam the band on each part it can slide over. Skins are checked against it, so a Skin never has to guess where a Seam goes.
_Avoid_: Seam map, joint list

**Food**:
Pieces in the Arena that a Snake eats to gain Length.
_Avoid_: Pellets, orbs, dots

**Remains**:
The Food a dead Snake leaves along where its body was; it stands out from ordinary Food and is worth more.
_Avoid_: Death food, loot, corpse

**Power-up**:
An item that appears in the Arena and gives the Snake that eats it a special ability for a short time. Any Snake can eat one, Bots included. It isn't Food: it adds no Length. Each Power-up is one kind: **Super Speed**, **Super Magnet**, **Fangs** or **Scales**.
_Avoid_: Pickup, item, orb, bonus (Bonus means points)

**Super Speed**:
A Power-up that makes the Snake that eats it faster for a while, with no finger needed. Boost still adds its extra speed on top, from the Boost budget as usual.
_Avoid_: Speed-up, speed boost (Boost is the held burst)

**Super Magnet**:
A Power-up that makes the pull every Snake has on nearby Food and Remains reach much further, and pull faster, for a while.
_Avoid_: Big magnet, magnet (the ordinary pull every Snake always has)

**Fangs**:
A Power-up that lets the Snake that eats it Bite any body it hits for a while, even a longer Snake's. A Head-on still goes to the longer Snake.
_Avoid_: Bite power-up, Super Bite (Bite is what a head does to a body)

**Scales**:
A Power-up that stops any Snake Biting the body of the Snake that eats it for a while: a Snake that hits it bounces off, even a longer one, even with Fangs. A Head-on still goes to the longer Snake.
_Avoid_: Shield, armor, invincible (a Head-on still kills)

**Boost**:
A held burst of extra speed, triggered by holding a second finger anywhere. It costs no Length; how long it lasts is limited by the Boost budget.
_Avoid_: Sprint, dash, turbo

**Boost budget**:
How much Boost a Snake has stored, measured in seconds of Boost. It drains while the Snake Boosts and slowly refills while it doesn't, up to a maximum. When it runs dry, Boost stops until the second finger is lifted.
_Avoid_: Stamina, energy, fuel

**Bite**:
A longer Snake's head cutting through a shorter Snake's body; everything behind the cut becomes Remains. Under the "size decides" body-hit rule, any Snake longer than the one it hits Bites.
_Avoid_: Cut, chomp, eat (when you mean a Snake)

**Bounce**:
A Snake's head glancing off the body of a Snake that isn't shorter than it (a longer one, or one of exactly the same Length). Nobody is hurt: the head is pushed back out and turns to slide along the body, as at the wall.
_Avoid_: Crash, collision (too broad), knock-back

**Head-on**:
Two Snakes' heads touching each other, as opposed to a head touching another Snake's body.
_Avoid_: Head-to-head, collision (too broad)

**Game**:
One play from the first Round until the Player's Snake fails a regular Round with no Lives left; a series of Rounds.
_Avoid_: Session, match, run

**Life**:
A spare go at a regular Round the Player failed: the Round starts again, fresh, instead of the Game ending. A Game starts with 2 in reserve and earns more as it goes, and failing spends one at once. Its symbol is a tiny Snake in the Player's color. Plural **Lives**.
_Avoid_: Heart, health, continue

**Round**:
One stage of a Game: a fresh Arena with its own Start Length and settings. In a regular Round, the Player clears it by reaching the Goal Length and fails it by dying (or, in some later Rounds, by running out of time), which spends a Life or, with none left, ends the Game. A Special Round has no Goal Length and never ends the Game.
_Avoid_: Level, stage, wave

**Special Round**:
A short Round that comes at a fixed rhythm and flips the usual settings in a playful way (for example, many Bots that are all easy). It has no Goal Length: it runs to the bell, a fixed time for its kind, or until the Player's Snake dies, and either way it earns the Length gained × a multiplier that grows each Special Round. It never ends the Game. Any Round that isn't a Special Round is a regular Round.
_Avoid_: Bonus round (Bonus means points)

**Start Length**:
The Length the Player's Snake has at the start of a Round. It doesn't carry over from the Round before.
_Avoid_: Starting size, initial size

**Goal Length**:
The Length that clears a regular Round. A Special Round has none.
_Avoid_: Target, Target Length (Target Time is a time, not a Length), goal size, finish

**Score**:
The points a Game earns. Each cleared Round adds the Length gained (final Length − Start Length) plus a speed bonus for each whole second under the Round's Target Time. Each Special Round adds its Length gained × its multiplier. A failed attempt at a regular Round adds nothing.
_Avoid_: Points total, Length (when you mean the score)

**Target Time**:
The time, set per regular Round, by which a clear no longer earns any speed bonus. Players see it on screen as "Target time", so code, docs and screens all use the same name.
_Avoid_: Par Time (its old name, in older reports and tickets), time limit (a different thing: running out of it fails the Round)

**Simulated Player**:
The computer steering the Player's Snake in place of a kid: in the Round simulation, to measure how long a Round takes and how often it's cleared, and in the `?sim=` testing aid. It plays at a chosen Bot skill and, unlike a Bot, always heads for the Goal Length and never attacks, except at Expert, which attacks as a strong kid does.
_Avoid_: Par Bot (its old name, in older reports and tickets), test player, AI player

**Best Score**:
The highest Score any Game has reached on this device, kept together with the Round that Game reached.
_Avoid_: High score, record

**Charm**:
A small thing one Player makes and sends to a friend by link, which shows on the title screen and does nothing else. The first and only kind is a snake egg in a color the Player picks, unlocked by a high enough Best Score. A Player's own Charm sits in a nest on the shelf; friends' Charms line up beside it.
_Avoid_: Gift, reward, sticker, badge, unlockable, customization (a broader thing: changing how the game looks)

**Charm link**:
The link that carries one Charm to a friend: the Charm page's address with the Charm in its fragment. Opening it, installing from it, or pasting it into the game puts the Charm on the friend's shelf.
_Avoid_: Share link (that's the plain game address), invite, code

**Diagnostics mode**:
A grown-ups' readout of how the game is running, turned on and off by a triple tap on the Round badge, and kept on by the device until it is turned off. It shows the frame rate while playing, and this launch's start-up times while the game is still.
_Avoid_: Debug mode, dev mode, stats overlay, FPS meter (the frame rate is one diagnostic, not the mode)

**Steering**:
How the Player's finger turns their Snake, picked on the settings card: **Follow my finger**, where the head turns toward the finger, or **Joystick**, where it turns the way the finger has moved from where it touched down.
_Avoid_: Controller, controls, absolute, relative

**Count**:
One event in play (a launch, a Game started, the Round a Game ended in, a link shared, the Steering changed) sent to GoatCounter as a name and nothing else, so it's known how the game is played but never who played it.
_Avoid_: Analytics, tracking, telemetry, stats, metrics, hit

**Preview Build**:
A build of one open pull request, published at `preview/pr<N>/` so grown-ups can play the change on the iPad before it merges. It never saves a Best Score and is removed when the pull request closes. Each push to the pull request publishes its next version.
_Avoid_: Review Build (its old name, in issue 101), staging, beta, prototype (a prototype is a throwaway experiment, not a pull request)
