# California guidelines

How we have made a Skin from the owner's drawing of a real snake: the Mountain Kingsnake
([#308](https://github.com/djspoons/snakes/issues/308)) and the Frisco Garter
([#324](https://github.com/djspoons/snakes/issues/324)), both Californian. These are recommendations, not spec. A
Skin doesn't have to follow them, and nothing tests them. The rules a Skin must pass are in
[`spec/v1.md`](spec/v1.md) 8.2 (Skins) and 12 (the Skin checker). Use these guidelines when the owner asks for a Skin
"the way we did the kingsnake" or "the California way".

## 1. What to ask for

The more of these the drawing has, the less is left to guess:

- **The snake as a whole**, on a curve, seen from the side or a little above. It shows how the pattern sits on a round
  body, and what shows from above.
- **The pattern laid flat:** a strip with the length of the body across it and the way round it down it. One strip
  should be about one repeat (136 units, about as long as a full-size Snake is round).
- **The head**, from the side and, if possible, from above.
- **A close-up of the scales**, if their shape matters (Frisco's hexagons).

## 2. Read the drawing, and say how you read it

Before tracing, write down how you read the strip: which edge is the spine, where the belly is, and which side is
which. Say it in the first reply and on the issue, so the owner can correct it early. For example, on Frisco the
strip's thin blue top and bottom edges are one stripe down the spine, split in two, and the wide blue middle is the
belly.

## 3. Trace it, don't reinvent it

The kingsnake's first five versions were patterns invented in code, and the owner wasn't satisfied with any of
them. Trace the drawing, and make only the small edits the game needs:

- **Straighten** the strip between its drawn edges, since drawn bands lean and wander.
- **Make it tile:** choose where the repeat starts and ends so both ends fall in a gap, not through a patch. Each
  side of the body can have its own window.
- **Pick the colors out** of the photo by color, then clean them up. The red and black in colored pencil come out
  well. Pale colors, like blue on paper, need smoothing.
- **Keep it uneven as drawn.** The owner likes the hand-drawn irregularity: patches of different sizes, edges that
  wander a little.

Write the tracing as a small script: the photo goes in, and `body.png` and `head.png` come out. Rounds of changes are
then a new number in the script, not a redrawing. What ships is the pictures (spec 8.2). Start from the two in
`scripts/skin-trace/`, and keep the new Skin's script, drawing and strip there in a folder named for its id, so it can be
changed again later:

- `mtn/` reads no picture. `trace.py` has the drawing's edges as points, read off by eye, and `make.py` draws smooth shapes
  through them. This suits a pattern of smooth bands.
- `frisco/` reads the strip. `seg.py` sorts its pixels by color, and `make.py` gives each scale the color most of it
  shows. This suits a pattern that follows the scales.

Each folder's `sheet.py` makes the sheet in section 7.

## 4. Let the colors follow the scales (Frisco)

When the owner says the colors follow the scales, tile the body with scales and give each scale the one color most of
it shows in the drawing. Every color edge then steps along scale edges.

- Frisco uses flat-topped hexagons, longer along the body than round it. It has 64 to a repeat and 39 round the body,
  a little uneven.
- Place the edges of long stripes between rows of scale centers, not through them. Otherwise one scale sticks out and
  the edge becomes more ragged than a stripe may be (6 px a side).
- Make the head's scales the same size as the body's. The body's are fixed in units along the body but grow with the
  Snake round it, while the head's grow with the head, so match them at a mid-sized Snake.
- Keep lines of the belly's line color off the belly's first row or two. The game smooths the picture across the belly's
  edge, so a line there shows on the back's side in the back's line color, as a faint dotted line down each side.
- Draw the scale lines on top. Lines on the red or the belly can be their own layer. Lines inside a stripe must be
  drawn in the stripe's own layer at part strength, or the stripe stops being a stripe (spec 8.2, *Pictures*).

## 5. Fit the game's rules

The drawing seldom passes the Skin checker as drawn. These are the usual fixes, smallest first:

- **Pick the ground color on purpose.** The back and belly colors are the ground, and the pattern is layers over it.
  A stripe down the whole body must be plain, so put any patches inside a long band on the ground color. Frisco's
  ground is black, so its blue stripes are stripes and its red patches sit on the black.
- **Keep patches off stripes.** A patch that touches a stripe joins it, and the stripe stops being a stripe. Leave at
  least one scale of ground between them.
- **Leave a gap where the collar ends.** The collar cuts every piece that isn't a stripe down the whole body, at
  column 114 of `body.png` at every size. Slide the pattern so nothing but stripes crosses that column, with a few
  pixels to spare.
- **Match the back of the head to the neck** (rule 10). Carry the neck's stripes on over the head's back rim, and
  start the head's own pattern just ahead of it.
- **Dark colors on the back** (rule 13). No more than half of the back may be dark: black has to be a soft black
  (Mountain Kingsnake's `#4a4542`), lines on the red a lighter red, and a wide dark band narrower than drawn.
- **Belly line:** a pattern that runs on all the way round usually looks better without it (`"bellyLine": false`).

## 6. Think about the camera

The game shows a Snake from above, at a slight angle, so the back fills most of what you see and the sides are
squeezed at the edges. A strip that looks right flat may need its bands moved or narrowed to look right in play. On
Frisco the owner asked for the black and red band to be narrower and the spine stripe thinner, so more blue shows.
Expect a round or two of this.

## 7. Show it side by side, every round

Each round, send a comparison sheet, numbered (`v1`, `v2`, ...), with:

- the drawing, and the strip;
- the traced repeat, unrolled like the strip, in the Skin's colors;
- the Snake in the game on an iPad Air screen, crossing itself;
- the head, close up, beside the drawn head.

Say what changed since the last round and why, and say what the game's rules forced. Keep the Skin hidden behind
`?skin=<id>` with its two `?screen=` shots, as the other new Skins are. The owner often tweaks the colors, because a
colored pencil seldom matches the real snake (Frisco's blue got lighter, then a touch greener).
