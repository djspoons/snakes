# Asset credits

Unless listed below, everything in `assets/` is © 2026 The Snakes contributors,
licensed under [CC BY-SA 4.0](../LICENSES/CC-BY-SA-4.0.txt).

To attribute these assets when reusing them, credit "The Snakes contributors",
link to this repository, and note the license (CC BY-SA 4.0).

## What's here

- `icons/`: the Home Screen and manifest icons. `icon.svg` is the drawing; the PNGs
  are rendered from it by `scripts/icons.mjs`.
- `charm-egg-preview.png`: the preview picture an egg Charm link shows in Messages (spec 8.11),
  rendered by `research/prototypes/charm-preview/render.js`.
- `charm-egg-drawing.jpg`: the snake egg Charm, drawn by hand for Snakes by one of its youngest contributors.
  `research/prototypes/charm-egg-trace/trace.py` traces it into `src/app/egg-paths.js`.

## Third-party assets

Anything not made for this project goes here, and gets a matching entry in
`REUSE.toml`. Only use assets whose license is compatible with CC BY-SA 4.0
(e.g. CC0, CC BY, CC BY-SA). Avoid NC/ND-licensed material.

| File | Author | Source | License | Changes |
| ---- | ------ | ------ | ------- | ------- |
| `src/vendor/nunito/nunito.woff2`, the game's typeface | The Nunito Project Authors | [googlefonts/nunito](https://github.com/googlefonts/nunito), by way of `@fontsource-variable/nunito` 6.0.1 | [SIL OFL 1.1](../LICENSES/OFL-1.1.txt) (a font license, kept apart from the art) | None: Latin letters only, as Fontsource ships it |
