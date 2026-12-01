# Snakes

A browser-based game.

## Layout

```
src/        game code              GPL-3.0-or-later
assets/     art, audio, fonts, …   CC-BY-SA-4.0
LICENSES/   full license texts
REUSE.toml  which license applies to which path
```

## License

This project is [REUSE](https://reuse.software)-compliant; `REUSE.toml` is the
authoritative mapping from paths to licenses.

- **Code** is licensed under the GNU General Public License, version 3 or
  (at your option) any later version. See [`LICENSE`](LICENSE).
- **Assets** in `assets/` are licensed under the Creative Commons
  Attribution-ShareAlike 4.0 International license. See
  [`LICENSES/CC-BY-SA-4.0.txt`](LICENSES/CC-BY-SA-4.0.txt) and
  [`assets/CREDITS.md`](assets/CREDITS.md) for attribution, including any
  third-party assets.

### For contributors

New source files should start with an SPDX header:

```js
// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later
```

Files without a header fall back to `REUSE.toml`. Check compliance with:

```sh
uvx --from 'reuse[charset-normalizer]' reuse lint
```

By contributing, you agree that your code is licensed under GPL-3.0-or-later
and your assets under CC-BY-SA-4.0.
