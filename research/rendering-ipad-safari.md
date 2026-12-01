# Rendering in iPad Safari

Research ticket: "Rendering in iPad Safari" (djspoons/snakes issue 4). Researched 2026-11-30.

**Question.** Which rendering approach keeps many Snakes (the Player plus perhaps 10–30 Bots, each with many body segments, plus food pellets: potentially thousands of circles on screen) moving smoothly in iPad Safari? The options are plain Canvas 2D, a WebGL rendering library (PixiJS), or a full game framework (Phaser).

This is input to a decision, not the decision itself. Terms follow [`CONTEXT.md`](../CONTEXT.md).

## TL;DR

- **The browser sets the frame-rate ceiling, not the renderer.** On ProMotion iPads, Safari runs `requestAnimationFrame` at **60 Hz by default**. It reaches 120 Hz only if the user turns off a Safari feature flag, and that flag reportedly does not apply to Home Screen web apps. In Low Power Mode, Safari deliberately throttles rAF to **30 fps**. The game has to be frame-rate independent whatever we render with.
- **On retina, the cost is fill rate.** Every iPad that runs iPadOS 26 has a ~2x display. A canvas at full `devicePixelRatio` therefore fills about 4x the pixels of a 1x canvas: ~3.9 M pixels on an 11" iPad (A16).
- **PixiJS v8 (WebGL)** batches thousands of same-texture sprites into a few draw calls, handles devicePixelRatio with one option (`resolution` + `autoDensity`), and ships an official agent skill inside its npm package. It is actively released: 12 stable releases in the last 12 months, latest 8.23.0 (2026-11-11). Cost: about 160 KB gzipped for a minimal app.
- **Phaser 4** is the heaviest option (about 370 KB gzipped, minimal app). Most of what it adds (scenes, loader, physics, tweens) is not what this game needs. **Its renderer has no devicePixelRatio / resolution setting**, so by default it draws at 1x and looks soft on retina unless we work around it. v4.0.0 only shipped in April 2026.
- **Plain Canvas 2D** needs no dependency and is the API an AI agent knows best and that never changes under us. Drawing each Snake as one thick stroked path keeps the number of draw calls small. But I found **no rigorous primary benchmark of Canvas 2D at thousands of draws per frame on iPad Safari**, so its headroom on older iPads is unproven.
- **Suggested direction (to decide):** PixiJS v8 on its WebGL renderer, with game logic in plain TypeScript that knows nothing about rendering. Measure a stress scene on the oldest iPad the kids actually use before committing. Plain Canvas 2D is a credible choice for the throwaway prototype if we want zero dependencies, as long as the same logic/render split is kept.

## 1. What iPad Safari does to the frame loop

### requestAnimationFrame on ProMotion (120 Hz) iPads

- Safari holds page rendering updates, which include rAF callbacks, to about 60 Hz on ProMotion displays by default. A WebKit feature flag, "Prefer Page Rendering Updates near 60fps", controls this. Turning it off lets rAF run at 120 Hz on ProMotion iPad Pros (Settings → Safari → Advanced → Feature Flags). Source: WebKit Bugzilla [bug 173434 "Support for 120Hz requestAnimationFrame"](https://bugs.webkit.org/show_bug.cgi?id=173434) and its [webkit-unassigned list thread](https://lists.webkit.org/pipermail/webkit-unassigned/2023-August/1116072.html).
- The flag reportedly affects Safari itself but **not Home Screen web apps or WKWebView**. See WebKit bugs [272226](https://bugs.webkit.org/show_bug.cgi?id=272226) ("The 'Prefer … 60 fps' Feature Flag does not affect PWAs") and [294338](https://bugs.webkit.org/show_bug.cgi?id=294338) (WKWebView 120 Hz request, June 2025). These matter if the game is later added to the Home Screen (see the separate *iPad Safari web-app limits* ticket).
- WebKit has an open explainer discussion about permission-gated high frame rates: [WebKit/explainers issue 89](https://github.com/WebKit/explainers/issues/89). I found no Safari 26.x or 27 release note that changes the 60 Hz default.

**Implication:** we cannot ask kids to flip Safari feature flags, so plan for **60 fps as the real ceiling on every iPad**. 120 Hz is a bonus some laptops will show during testing.

### Low Power Mode and throttling

- WebKit deliberately throttles rAF to **30 fps in Low Power Mode on iOS/iPadOS** to save battery. This was added in 2017 ("[iOS] Throttle requestAnimationFrame to 30fps in low power mode", [webkit-reviews, Feb 2017](https://lists.webkit.org/pipermail/webkit-reviews/2017-February/497675.html)). A WebKit developer later confirmed it is intentional in [bug 215745](https://bugs.webkit.org/show_bug.cgi?id=215745), where the iOS 13 behaviour without it was treated as a bug.
- Safari also throttles rAF in cross-origin iframes ([bug 215745 thread](https://bugs.webkit.org/show_bug.cgi?id=215745)). This is relevant only if the game is ever embedded in another site.

**Implication for any renderer:** the simulation must not assume a fixed 16.7 ms frame. Use a fixed-timestep simulation with an accumulator, or scale movement by delta time. Then a Snake moves at the same speed at 30, 60 or 120 fps, and Bots behave the same on every device. PixiJS's `Ticker` exposes `deltaMS` and caps runaway deltas with `minFPS` (default 10). Phaser has `fps.limit` / `fps.min`. Canvas 2D gets the rAF timestamp. All three can do this; it is a game-loop decision, not a renderer decision.

### devicePixelRatio and retina cost

- Example panel: the iPad (A16) is 2360×1640 at 264 ppi ([Apple tech specs](https://support.apple.com/en-us/122240)). At the 2x scale iPadOS uses, that is ~1180×820 CSS px, so a full-resolution backing store is ~3.9 M pixels per frame. I took the 2x scale from iPadOS's standard behaviour, not from that page; confirm `devicePixelRatio` on a real device during the spike. iPadOS 26 supports iPad 8th gen and later, iPad Air 3rd gen and later, iPad mini 5th gen and later, and all iPad Pro 11"/12.9" 3rd gen and later ([Apple: iPadOS 26 compatible models](https://support.apple.com/en-gb/guide/ipad/ipad213a25b2/26/ipados/26)). All of these are retina.
- Safari caps a single canvas at **16,777,216 pixels of area** on iOS ("Canvas area exceeds the maximum limit (width * height > 16777216)", in WebKit's own [iOS layout-test expectations](https://webkit.googlesource.com/WebKit/+/470ae38ff3e05759f8b4fd56c07fa7f7d393ece2/LayoutTests/platform/ios/fast/canvas/canvas-too-large-to-draw-expected.txt)). It also caps total canvas memory per page; WebKit bug reports quote 384 MB ([bug 230855 thread](https://lists.webkit.org/pipermail/webkit-unassigned/2021-September/998301.html)). A full-screen 2x canvas is well inside both. Two cases risk the caps: very large offscreen canvases (for example, pre-rendering the whole Arena into one canvas) and many cached textures.
- A full-dpr canvas fills ~4x the pixels of a 1x canvas. This applies equally to Canvas 2D and WebGL; it is GPU fill rate and memory bandwidth. A common, cheap lever is to cap the render resolution, for example `Math.min(devicePixelRatio, 2)`. PixiJS's own performance guide recommends this pattern for mobile ([PixiJS 3D performance guide](https://pixijs.com/3d/guides/concepts/performance)). A further option for older iPads is rendering at 1.5x.

### How Safari draws: GPU process, WebGL on Metal, WebGPU

- Since Safari 15, WebGL runs on Metal via ANGLE, and WebGL 2 is supported ([WebKit: New WebKit Features in Safari 15](https://webkit.org/blog/11989/new-webkit-features-in-safari-15/)).
- Safari draws 2D canvas and WebGL in a separate GPU process ([WebKit Features in Safari 17.0](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/)). Bug reports from that transition describe slowdowns when content issues many per-frame canvas operations, for example per-frame `drawImage` that creates new textures ([bug 237424](https://bugs.webkit.org/show_bug.cgi?id=237424), [bug 231157](https://bugs.webkit.org/show_bug.cgi?id=231157)). *My inference, not a measured result:* this architecture puts a per-call cost on thousands of individual Canvas 2D calls each frame. WebGL batching avoids that cost by sending few large draw calls.
- WebGPU ships in Safari 26.0 on iPadOS ([WebKit Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)), but only on iPadOS 26+. We don't need it. PixiJS treats WebGPU as experimental and defaults to WebGL (see below).

## 2. The three options

### A. Plain Canvas 2D

- **Maintenance / versions:** a web standard with no dependency, so there is nothing to upgrade and nothing to drift.
- **Bundle:** zero. A minimal canvas + rAF + pointer listener bundle measured **235 bytes gzipped** (my esbuild measurement, method below).
- **Performance techniques** ([MDN: Optimizing canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)):
  - Pre-render repeated shapes to an offscreen canvas and copy them with `drawImage`.
  - Batch draw calls, e.g. draw one polyline instead of many lines.
  - Avoid sub-pixel coordinates.

  For this game, these suggest two body styles:
  - *Body as one stroked path per Snake:* `lineWidth` = body width, `lineCap/lineJoin = 'round'`, with a second, narrower stroke for a highlight. That is ~31 Snakes × 2 strokes per frame, however long the Snakes get.
  - *Body as a pre-rendered circle sprite per segment:* one `drawImage` per segment, which can mean thousands per frame.
- **Evidence gap:** I found no primary benchmark with stated methodology that measures Canvas 2D at thousands of `drawImage`/`arc` calls per frame in iPad Safari. The headroom on an older iPad (A12/A13 class) is **unproven** and must be measured. The path-per-Snake technique sidesteps most of the risk; per-segment sprites are where it would show.
- **devicePixelRatio:** manual. Set `canvas.width = cssWidth * dpr`, set the CSS size, and `ctx.scale(dpr, dpr)`. About 10 lines.
- **Input:** native Pointer Events, supported in Safari since 13 ([WebKit: New WebKit Features in Safari 13](https://webkit.org/blog/9674/new-webkit-features-in-safari-13/)). Safari 13.1 added mouse/trackpad on iPadOS and explicitly advises Pointer Events over touch events, because a trackpad sends no touch events ([WebKit: Safari 13.1](https://webkit.org/blog/10247/new-webkit-features-in-safari-13-1/)). Drag steering needs `touch-action: none` on the canvas and `setPointerCapture`.
- **AI build/maintain:** the strongest of the three. The API is small, stable and heavily represented in training data, and there is no library version drift. The cost is that we hand-write camera transforms, culling and DPR handling. That is not much code for this game.

### B. PixiJS v8 (WebGL rendering library)

- **Maintenance / versions:**
  - Latest **8.23.0**, published 2026-11-11, MIT, per the [npm registry](https://registry.npmjs.org/pixi.js).
  - 12 stable releases in the last 12 months (8.15.0 in Jan 2026 through 8.23.0), per npm registry release times.
- **Renderer choice:**
  - In the 8.23.0 source, `autoDetectRenderer` tries renderers in the order `["webgl", "webgpu", "canvas"]` by default (`lib/rendering/renderers/autoDetectRenderer.mjs` in the npm package).
  - The bundled reference says `WebGLRenderer` (WebGL2) "is the production choice and the default". It describes WebGPU as "experimental" and the Canvas renderer as "a last-resort 2D backend with a reduced feature set" (`skills/pixijs/references/core-concepts/renderers.md` in the npm package).
  - So on iPad Safari we get WebGL2 on Metal.
- **Performance features relevant here** (`skills/pixijs/references/performance.md`, and the [PixiJS performance tips](https://pixijs.com/8.x/guides/concepts/performance-tips)):
  - Sprites, small Graphics and Text share one batcher. Mixing them doesn't break a batch; changing blend mode, exceeding ~16 texture sources, or using filters/masks does. One circle texture tinted per Snake means the whole Arena can render in a handful of draw calls.
  - Graphics batch like sprites while under ~200 vertices. A changing Graphics re-tessellates, so prefer moving sprites, or bake a Graphics to a texture with `generateTexture`.
  - `ParticleContainer` is meant for very large counts of simple quads. PixiJS's vendor benchmark reports ~200,000 sprites vs ~1,000,000 particles at 60 fps on an M3 MacBook Pro ([PixiJS blog: ParticleContainer v8](https://pixijs.com/blog/particlecontainer-v8)). That is a desktop vendor figure with little methodology, and not iPad evidence. It does show that a few thousand segments + pellets is two to three orders of magnitude below where batching saturates. This could suit pellets.
  - Culling is opt-in (`CullerPlugin`). The docs say to use it when GPU-bound and skip it when CPU-bound.
  - `MeshRope` can draw a Snake body as a textured strip along its points, an alternative to per-segment sprites (listed in the bundled skill's description).
- **devicePixelRatio:** `app.init({ resolution: window.devicePixelRatio, autoDensity: true })`; `app.screen` stays in CSS px (`skills/pixijs/references/application.md`). Capping is one expression.
- **Bundle:** a minimal app (Application, Sprite, Graphics, Container, ParticleContainer, pointer events, ticker) measured **~162 KB gzipped** (562 KB minified) as a single esbuild bundle. The prebuilt `dist/pixi.min.js` is 255 KB gzipped. PixiJS lazy-imports the WebGPU and Canvas renderers, so with code splitting the WebGL path loads less up front.
- **Input:** a federated event system over Pointer Events. Drag uses `pointerdown` + `globalpointermove`; note that v8's `pointermove` fires only over the object (`skills/pixijs/references/events.md`). Using raw DOM Pointer Events on the canvas is equally fine for a single drag-to-steer control.
- **Context loss:** GPU renderers must survive WebGL context loss (iPadOS can drop GPU contexts under memory pressure or backgrounding). PixiJS has a GC/teardown system; we should test background → foreground on a real iPad.
- **AI build/maintain:**
  - Good, with one real risk: **v7 → v8 API churn**. v8 has async `app.init()`, shape-then-fill Graphics (`.circle().fill()` instead of `beginFill/drawCircle`), and ParticleContainer no longer accepts Sprites. Training data is full of v7 examples, so an agent will write v7 code by reflex.
  - Mitigation: **PixiJS ships an official agent skill inside the npm package** (`node_modules/pixi.js/skills/pixijs/SKILL.md`, MIT). It has a "pitfalls that fail silently" list aimed exactly at these mistakes, and topic references (application, events, ticker, performance, Graphics, ParticleContainer). Pinning the version and pointing the agent at that skill largely closes the gap.
  - PixiJS is a renderer only. The game loop, collision and Bot logic stay ours, which keeps them testable without a GPU.

### C. Phaser 4 (full game framework)

- **Maintenance / versions:**
  - Latest **4.2.1**, published 2026-07-09, MIT, per the [npm registry](https://registry.npmjs.org/phaser).
  - 4.0.0 "Caladan" shipped 2026-04-10, built on "a brand-new, highly efficient WebGL renderer", followed by 4.1.0 (30 Apr) and 4.2.0 (19 Jun) (`changelog/v4/` in the npm package; [Phaser 4 download page](https://phaser.io/download/phaser4)).
  - 4 stable releases in the last 12 months, none since July.
- **Renderer:**
  - WebGL. The v4 changelog says "The Canvas renderer is still available but should be considered deprecated" (`changelog/v4/4.0/CHANGELOG-v4.0.0.md`).
  - Phaser's own docs say standard rendering "can handle tens of thousands of sprites with good performance". The new `SpriteGPULayer` renders "a million or more" quads, but only for GPU-animated, rarely-edited members, which is unsuitable for Snake bodies that change every frame (v4.0.0 changelog; [Phaser 4 rendering concepts](https://phaser.io/tutorials/phaser-4-rendering-concepts)). These are vendor claims; I found no independent iPad benchmark of Phaser 4.
- **devicePixelRatio: a real gap.** Phaser 3.50 removed the `resolution` config ("Phaser 3 has never properly supported HighDPI devices… Phaser 4 has been built with HighDPI screens in mind", `changelog/v3/3.50/CHANGELOG-v3.50.md`). Yet a search of the 4.2.1 source finds `devicePixelRatio` only in device detection (`src/device/OS.js`) and the Matter debug renderer, not in the game renderer or Scale Manager. The bundled scale skill documents only CSS `zoom`, which "affects CSS display size but not the canvas resolution".
  - *Inference from the source:* a Phaser 4 game renders at 1 CSS px = 1 canvas px by default, which looks soft on a 2x iPad. Getting crisp output means a workaround: oversize the game to `size × dpr` and scale it back down with CSS/zoom, then adjust all coordinates and input.
- **Bundle:** a minimal scene measured **~369 KB gzipped** (1.39 MB minified). Phaser imports as one namespace and barely tree-shakes; the prebuilt `phaser.min.js` is 352 KB gzipped.
- **Input:** a unified pointer system with multi-touch (`this.input`, `pointer1…pointer10`) and drag helpers (bundled `skills/input-keyboard-mouse-touch`). Fine for drag steering.
- **What it adds that we would use:** scenes (menu → play → game over), a loader, tweens and timers. **What we likely wouldn't:** Arcade/Matter physics. Arena-snake collision is head-vs-body circle tests, best done with our own spatial grid. We also wouldn't use tilemaps or the camera feature set beyond simple follow.
- **AI build/maintain:**
  - Phaser also ships agent skills in its npm package (`node_modules/phaser/skills/*`, 30 topics including a v3→v4 migration guide).
  - But training data is overwhelmingly Phaser 3. v4 replaced the pipeline renderer, FX/masks, tint, camera and shader APIs, so an agent will often produce v3 code.
  - The framework also owns the game loop and object lifecycle, which makes headless unit tests of game logic harder unless we deliberately keep logic outside Phaser objects.

## 3. Side-by-side

| | Canvas 2D | PixiJS v8 (WebGL) | Phaser 4 |
|---|---|---|---|
| Thousands of segments + pellets on iPad | Unproven at per-segment draws; fine with path-per-Snake (measure) | Batched; far below saturation per vendor numbers (measure on device) | Batched; "tens of thousands of sprites" per vendor (measure on device) |
| Frame-rate ceiling in Safari | 60 Hz default, 30 in Low Power Mode | same | same |
| Retina / DPR | Manual, ~10 lines | One option (`resolution`, `autoDensity`) | No built-in support; workaround needed |
| Bundle (gzip, minimal app) | ~0 KB | ~162 KB | ~369 KB |
| Input for drag steering | Native Pointer Events | Federated pointer events (or native) | Pointer system, multi-touch |
| Latest version / cadence | Web standard | 8.23.0 (2026-11-11), ~monthly | 4.2.1 (2026-07-09), 4.x since Apr 2026 |
| AI agent fit | Best-known API, no drift; more hand-written plumbing | Good; v7→v8 drift, mitigated by bundled official skill | v3→v4 drift is large; bundled skills help; framework owns the loop |
| Keeps game logic GPU-free / testable | Yes | Yes (renderer only) | Only with discipline |

## 4. Recommendation (input to the decision)

**Lean: PixiJS v8 on WebGL.** Keep game logic (Arena, Snakes, Bots, collisions, fixed-timestep loop) in plain TypeScript modules that don't import the renderer. The renderer reads the game state each frame and draws it.

- **Why:** it is the option where the stated worst case (30 Bots, thousands of segments, pellets) is clearly inside the library's comfort zone. DPR is one line, the bundle is moderate, and releases are steady. The official skill shipped in the package directly addresses the main AI-maintenance risk.
- **Trade-offs accepted:** ~160 KB of dependency, version drift we must manage (pin the version, read the bundled skill), and a WebGL context-loss path to test.

**Credible alternative: plain Canvas 2D**, especially for the throwaway prototype.

- Pick it if we value zero dependencies and the most AI-familiar API, and if we draw Snake bodies as stroked paths, not per-segment sprites.
- Risk: no evidence yet that it holds 60 fps on older iPads at the high end of the Bot/segment range.
- With the logic/render split above, moving from Canvas 2D to PixiJS later costs one renderer module.

**Not recommended: Phaser 4.** Its scenes, loader and physics don't pay for themselves in an arena-snake game. It lacks built-in retina support, costs about 2x PixiJS in bundle size, and v4 is young with heavy v3 training-data drift.

**Decision gate (whichever is chosen):** build a stress scene at the planned worst case: 1 Player + 30 Bots, the expected maximum segments, the pellet count, and dpr capped at 2. Play it on the **oldest iPad the kids actually use**, in normal and Low Power Mode, and read frame times. If Canvas 2D holds 60 fps there, it is enough. If it doesn't, PixiJS. That measurement, more than any desktop benchmark, should settle it. It also feeds the "Arena: … performance limits on iPad" item in the map.

## Method and limits

- **Verified first-hand from primary artifacts:**
  - Versions, publish dates and release cadence come from the npm registry JSON for `pixi.js` and `phaser`.
  - The PixiJS renderer default comes from 8.23.0 source in the npm tarball. The Phaser canvas-deprecation, SpriteGPULayer and DPR findings come from the 4.2.1 tarball's changelogs, skills and `src/`.
  - The bundled agent skills were read in both tarballs.
- **Bundle sizes:** measured with esbuild 0.24.2 (`--bundle --minify --format=esm`, single bundle, no code splitting) on three minimal apps doing equivalent work: create a canvas, draw a circle, listen for pointer moves, run a frame loop. Sizes are `gzip -9`. Real apps will be larger. The figures are relative, not absolute.
- **Fetch limits:** direct page fetches of webkit.org, bugs.webkit.org, pixijs.com and phaser.io were blocked in this session, so claims from those pages come from search-engine extracts of the official pages linked inline. Re-read the linked page before relying on an exact quote.
- **No device testing:** nothing here was measured on an iPad. All performance numbers are vendor benchmarks (desktop) or inference. The stress-scene gate above is the intended remedy.
- **WebKit bugs are not policy:** the 60 Hz ProMotion default and the PWA exception are documented in WebKit Bugzilla threads, not in an Apple developer doc, and could change in any Safari release.
