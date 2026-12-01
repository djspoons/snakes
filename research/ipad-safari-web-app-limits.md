# iPad Safari web-app limits for a full-screen drag-to-steer game

Research for the ticket *iPad Safari web-app limits* (djspoons/snakes#5). Researched 2026-11-30.

**Version context.** At the time of writing, the current release is Safari 27.2 on iPadOS 27 (released 2026-10-26), and 27.3 is in beta. iPadOS 26 shipped 2025-09-15. These dates come from the `browsers.safari_ios` release table in [MDN browser-compat-data 8.1.11](https://www.npmjs.com/package/@mdn/browser-compat-data), shortened to "BCD" below. Safari on iPadOS uses the same version numbers as the OS, so "iPadOS 16.4" and "Safari 16.4" mean the same release. Compatibility facts below come from BCD unless another source is named. BCD is the data behind MDN's compatibility tables.

**Source access note.** webkit.org, developer.mozilla.org, web.dev, caniuse and bugs.webkit.org could not be reached directly from the research environment. For those sources:

- WebKit blog wording comes from search-engine excerpts of the posts, and is marked *(excerpt)*.
- MDN prose was read from its source repo, [mdn/content](https://github.com/mdn/content).
- WebKit behaviour was checked against [WebKit source on GitHub](https://github.com/WebKit/WebKit) where possible.

Apple's Safari release notes were read directly from developer.apple.com.

---

## TL;DR for the game

| Want | Works on iPad? | How |
|---|---|---|
| Stop scroll / rubber-band while dragging | **Yes** | Fixed-size page (`position:fixed; overflow:hidden`) + `touch-action: none` on the game surface (iPadOS 13+). Belt-and-braces: non-passive `touchmove` → `preventDefault()`. `overscroll-behavior` alone is **not** enough. |
| Stop pinch-zoom | **Only on the game surface.** Safari ignores `user-scalable=no` (since iOS 10). | `touch-action: none` on the surface; optionally `gesturestart` → `preventDefault()`. |
| Stop double-tap zoom | **Yes** | `touch-action: none` or `manipulation`. |
| Stop text selection / long-press callout | **Yes** | `-webkit-user-select: none` (iOS needs the prefix), `-webkit-touch-callout: none`, `contextmenu` → `preventDefault()`. |
| Stop system edge swipes (Home indicator, Control Center, Notification Center, Dock/app switcher) | **No.** No web API exists. | Keep important touch targets and the start of a steering drag away from screen edges, and treat `pointercancel` as "finger lifted". Parents can use **Guided Access**. |
| Stop Safari's own left-edge back swipe | **Partly / unreliable** | Avoid creating history entries; in a Safari tab a non-passive edge `touchstart` + `preventDefault()` usually works. |
| True full screen in a Safari tab | **Partly.** The Fullscreen API works on iPad (16.4+ unprefixed, 12+ `webkit`-prefixed), but an un-hideable exit button is shown and **swiping down exits**. | Offer it as optional. Don't rely on it. |
| Full screen from the Home Screen | **Yes, "standalone"** (status bar still visible) | On iPadOS 26+, *any* site added to the Home Screen opens as a web app by default. For older versions use `<meta name="apple-mobile-web-app-capable">`, not a manifest, so shared links keep working (§2.5). |
| Share a custom skin by link | **Partly.** A link always opens in the browser, never in an installed web app, and the two don't share storage. | Paste box in the web app. For new installs the link doubles as the installer, **if the page ships no manifest**: the Home Screen icon then keeps the page's current URL, fragment included (tested on 26.5; §2.5). |
| Install from a shared link | **No.** No URL scheme or site-triggered install prompt exists, and WebKit opposes adding one. | Share a link or QR code. In a Safari tab, show a grown-ups-only "Share → Add to Home Screen" hint (§2.4). |
| Lock orientation | **No** | `orientation` manifest member and `screen.orientation.lock()` are both unsupported. Design for both orientations or show a "turn the iPad" screen. |
| Offline play | **Yes**, in Safari and Home Screen mode (service workers since iPadOS 11.3) | Service worker at `/snakes/sw.js`, registered with a relative URL. The default scope `/snakes/` is fine on GitHub Pages. |
| Keep best score | **Yes, with caveats** | `localStorage` is fine. In a **Safari tab** it is deleted after 7 days of Safari use with no interaction on the site. **Home Screen apps are exempt**, but they have **separate storage from Safari**. Call `navigator.storage.persist()` (15.2+; granted by heuristics that favour Home Screen apps). |

---

## 1. Stopping the browser from interfering with a drag

### 1.1 Pointer Events vs Touch Events

- **Pointer Events** have been supported since iPadOS 13 (Apple: [Safari 13 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-13-release-notes), "Added support for the Pointer Events API enabling consistent access to mouse, trackpad, touch, and Apple Pencil events."). `setPointerCapture` and `pointercancel` have also been supported since 13 (BCD).
- **Touch Events** have been supported on iOS since 3.2 (BCD). Desktop Safari does not support them.
- **Recommendation.** Use Pointer Events (`pointerdown`/`pointermove`/`pointerup`/`pointercancel` + `setPointerCapture`). The same code then works with a laptop mouse for testing, which the project needs.
  - Pointer Events cannot stop scrolling by calling `preventDefault()`. Only `touch-action` can, which is why the CSS in 1.2 is required ([MDN touch-action](https://github.com/mdn/content/blob/main/files/en-us/web/css/reference/properties/touch-action/index.md): "An application using Pointer events will receive a `pointercancel` event when the browser starts handling a touch gesture").
  - Recent fixes that matter here:
    - Safari 26.2 added fractional (sub-pixel) `clientX/Y` for `PointerEvent` and `TouchEvent` ([Safari 26.2 notes](https://developer.apple.com/documentation/safari-release-notes/safari-26_2-release-notes)).
    - Safari 27 fixed `preventDefault()` in `pointerdown` so that it suppresses the compatibility `mousedown`/`mouseup` on iOS ([Safari 27 notes](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes)).

### 1.2 `touch-action`

Support on iOS Safari (BCD):

| Value | iOS Safari |
|---|---|
| `auto`, `manipulation` | 9.3+ |
| `none`, `pan-x`, `pan-y`, `pinch-zoom` | 13+ |
| `pan-left/right/up/down` | not supported |

- `touch-action: none` on the game canvas or container disables browser panning and zooming for touches that *start* on it. MDN gives this as the main use case: "disable all gestures on an element … that provides its own dragging and zooming behavior – such as a map or game surface" ([MDN touch-action](https://github.com/mdn/content/blob/main/files/en-us/web/css/reference/properties/touch-action/index.md)).
- Changing `touch-action` after a gesture has started has no effect (same source). Set it in CSS up front.
- `manipulation` also disables double-tap zoom. WebKit introduced it for that purpose: "Putting `touch-action: manipulation;` on a clickable element makes WebKit consider touches that begin on the element only for the purposes of panning and pinching to zoom" ([WebKit blog, "More Responsive Tapping on iOS", Dec 2015](https://webkit.org/blog/5610/more-responsive-tapping-on-iOS/) *(excerpt)*). For the game surface, use `none`, which covers this. For menu buttons, `manipulation` is enough.

### 1.3 Passive listeners

- In WebKit on iOS, `touchstart`/`touchmove` listeners attached to **`window`, `document`, `<html>` or `<body>` are passive by default**, so `preventDefault()` in them is ignored. This is checked in source:
  - [`EventTarget::addEventListener`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/EventTarget.cpp) sets `passive = true` when the option is unset and `Quirks::shouldMakeEventListenerPassive` returns true.
  - [`Quirks::shouldMakeEventListenerPassive`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/Quirks.cpp) returns the `PassiveTouchListenersAsDefaultOnDocument` setting for touch-scroll-blocking events when the target is the window, document, root element or body.
  - That setting is on by default ([UnifiedWebPreferences.yaml](https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml)).
- **Rule.** Add any `touchmove` handler that must call `preventDefault()` either to the canvas element, or with an explicit `{ passive: false }`.

### 1.4 Page scroll and rubber-banding

- `overscroll-behavior` (`none`/`contain`) has been supported since iPadOS 16, but only partially. BCD notes: "The property has no effect on scroll containers that have no scrollable overflow" ([webkit.org/b/243452](https://webkit.org/b/243452)). So it **does not reliably stop the root bounce** on a page that doesn't scroll. Don't rely on it alone.
- What works:
  1. Make the document not scrollable: `html, body { position: fixed; inset: 0; overflow: hidden; }`, with the canvas sized to the viewport. Safari 26.4 fixed a bug where pages "that should not be able to scroll, such as with explicit `overflow: hidden`" could still be scrolled by gestures ([Safari 26.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-26_4-release-notes)). On older versions a little bounce may remain, which step 3 covers.
  2. Put `touch-action: none` on the game surface, and ideally on `body` as well, since nothing on the page scrolls.
  3. As a fallback, add a non-passive `touchmove` listener on the canvas that calls `preventDefault()`.
- Use `dvh`/`svh` or `window.visualViewport`/`resize` to size the canvas. These units have been supported since 15.4 ([Safari 15.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-15_4-release-notes)). The viewport can change size at any time on iPad (Split View, Stage Manager, iPadOS 26 windowing, entering or leaving fullscreen), so handle `resize`.

### 1.5 Pinch-zoom and the viewport meta tag

- Since iOS 10, Safari **ignores `user-scalable=no`, `minimum-scale` and `maximum-scale`**. WebKit: "Now, we ignore the user-scalable, min-scale and max-scale settings" ([WebKit blog, "New Interaction Behaviors in iOS 10", 2016](https://webkit.org/?p=7367) *(excerpt)*).
  - In WebKit source, `allowsUserScaling()` returns true whenever `m_forceAlwaysUserScalable` is set ([ViewportConfiguration.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/ViewportConfiguration.cpp)).
  - WebKit apps can turn that on via [`WKWebViewConfiguration.ignoresViewportScaleLimits`](https://developer.apple.com/documentation/webkit/wkwebviewconfiguration/ignoresviewportscalelimits), and Safari does.
- Still use `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`. The `width=device-width` part matters for fast taps and correct layout, and `viewport-fit=cover` matters for safe areas (iOS 11+, BCD).
- **What actually blocks pinch on the game.** `touch-action: none` on the surface (iPadOS 13+). Optionally also add `gesturestart` → `preventDefault()`. This is a non-standard WebKit `GestureEvent`, supported on iOS since 2 (BCD). A pinch that starts on an element *outside* the `touch-action:none` area can still zoom, so make the surface cover the whole page.

### 1.6 Text selection, loupe, callouts, tap highlight

- `-webkit-user-select: none`. iOS Safari supports `user-select` **only with the `-webkit-` prefix**. Desktop Safari gained the unprefixed form only in 27.3 (BCD).
- `-webkit-touch-callout: none` stops the long-press link/image callout. It is iOS-only and non-standard, supported since iOS 2 (BCD).
- `-webkit-tap-highlight-color: transparent`, supported on iOS since 4 (BCD).
- Call `preventDefault()` on `contextmenu` for long presses. Because the long-press timer runs during a slow drag, also keep the canvas free of selectable text and images.

### 1.7 System edge gestures

- Native apps can ask iPadOS to defer system screen-edge gestures, using [`UIViewController.preferredScreenEdgesDeferringSystemGestures`](https://developer.apple.com/documentation/uikit/uiviewcontroller/preferredscreenedgesdeferringsystemgestures). Apple: "Normally, the screen-edge gestures defined by the system take precedence over any gesture recognizers that you define … immersive apps can use this property."
  - **The web has nothing equivalent.** The manifest reference and BCD list no such member for Safari, and none of the 12.x–27.x Safari release notes reviewed add one.
  - So these can't be blocked: swipe up from the bottom (Home / app switcher / Dock), swipe down from the top-left/top-right (Notification Center / Control Center), and multi-finger multitasking gestures. When the system takes over a touch, the page gets `pointercancel` (or `touchcancel`).
- **Safari's back/forward edge swipe** (in a Safari tab):
  - It only navigates if there is history. If a kid opens the game from a link, there is.
  - A non-passive `touchstart` on touches near the left/right edge, calling `preventDefault()`, is a widely used workaround (iOS 13.4+). It is reported as **not foolproof**, and fails if the swipe starts while the page is still scrolling ([pqina.nl write-up](https://pqina.nl/blog/blocking-navigation-gestures-on-ios-13-4/); [ionic-framework#22299](https://github.com/ionic-team/ionic-framework/issues/22299)). These are secondary sources, so verify on the device.
  - In **Home Screen** mode, the app starts with fresh history, so as long as the game never calls `history.pushState` or navigates, there is nothing to swipe back to. Whether an edge swipe can still navigate inside a Home Screen app is reported inconsistently (same sources), so verify on the device.
- **Design implications.**
  - Keep HUD buttons and "tap to start" away from the edges, roughly 20–30 pt plus the safe-area insets.
  - If `pointercancel` arrives mid-drag, treat it as the finger lifting and keep the Snake going straight rather than steering wildly.
- **Guided Access.** For a parent who wants zero escapes, iPadOS Guided Access locks the iPad to one app, can disable touch in chosen screen areas, and is ended by triple-clicking the top/Home button plus a passcode ([Apple Support: Use Guided Access](https://support.apple.com/en-us/ht202612)). It works with Safari or with a Home Screen web app.

---

## 2. Full-screen options

### 2.1 Fullscreen API in a Safari tab

- **iPad only, not iPhone.** Supported `webkit`-prefixed since iPadOS 12 and unprefixed since iPadOS 16.4 (BCD; [Safari 12 notes](https://developer.apple.com/documentation/safari-release-notes/safari-12-release-notes) "Added support for viewing HTML elements in full screen on iPad"; [Safari 16.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes) "Added support for the unprefixed Fullscreen API on macOS and iPadOS").
- BCD marks iPad support as **partial**: "Shows an overlay button which can not be disabled. Swiping down exits fullscreen mode, making it unsuitable for some use cases like games."
- The `options` parameter (`navigationUI`) is not supported on iOS. The promise return has been supported since 16.4 (BCD).
- `requestFullscreen()` needs a user gesture. Since 27.3 (beta) it also consumes user activation ([Safari 27.3 notes](https://developer.apple.com/documentation/safari-release-notes/safari-27_3-release-notes)).
- Exit triggers:
  - Focusing a text-entry field exits fullscreen (narrowed to text-entry elements only in [Safari 26](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes)).
  - Detaching a hardware keyboard exits it ([Safari 26.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-26_4-release-notes)).
- In Safari, `@media (display-mode: fullscreen)` is *never* true, even while using the Fullscreen API. Detect fullscreen with `document.fullscreenElement` instead (BCD note, citing [mdn/browser-compat-data#18807](https://github.com/mdn/browser-compat-data/issues/18807#issuecomment-2607031785)).
- **Verdict.** It's fine as an optional "big screen" button, but a downward drag is a normal steering move and can exit fullscreen. **Home Screen standalone mode is the more reliable path.**

### 2.2 Add to Home Screen (standalone web app)

- **Manifest support on iPadOS** (BCD `manifests.webapp`):

  | Member | Status on iPadOS |
  |---|---|
  | `name`, `short_name`, `start_url`, `scope`, `display` | 11.3+ |
  | `theme_color` | 15+ |
  | `icons` | 15.4+, used only when no `apple-touch-icon` is present |
  | `id` | 16.4+ |
  | `display: "fullscreen"`, `display: "minimal-ui"` | **not supported** |
  | `orientation` | **not supported** |
  | `background_color`, `display_override`, `shortcuts` | not supported |

  Only `browser` and `standalone` work as `display` values. By the manifest's fallback rules, `fullscreen` drops back to `standalone`.
- **iPadOS 26 change.** "Added support for any website to become a web app on iOS or iPadOS" ([Safari 26 notes](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes)). The Add to Home Screen sheet now has an **"Open as Web App"** toggle, on by default, so every site added to the Home Screen opens as a web app even without a manifest ([WebKit blog, "WebKit Features in Safari 26.0", Sept 2025](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) *(excerpt)*). On iPadOS ≤ 18 a site needed `display: standalone` in the manifest, or `<meta name="apple-mobile-web-app-capable" content="yes">`, to open standalone. ~~Ship the manifest anyway: it controls name, scope, start URL and icon.~~ **Superseded by §2.5:** ship no manifest, so skin links can double as the installer. Apple's meta tags supply the name, the icon and standalone mode.
- **Icon.** Use `<link rel="apple-touch-icon" href="apple-touch-icon.png">` (PNG). Apple's guide gives iPad sizes of 152×152 and 167×167, and 180×180 is the usual single choice. It also describes falling back to `apple-touch-icon.png` at the site root ([Apple, Configuring Web Applications](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html), archived guide). On GitHub Pages the "root" is `djspoons.github.io/`, not `/snakes/`, so **use the explicit `<link>`**.
- **What standalone looks like.** There is no Safari UI, but the system **status bar is still shown** (same Apple guide). Use `apple-mobile-web-app-status-bar-style` = `black-translucent` together with `viewport-fit=cover` to draw under it. Then pad HUD elements with `env(safe-area-inset-*)` (iOS 11.3+, BCD), because iPads without a Home button have rounded corners and a Home indicator at the bottom. Safari 15 adjusted these insets for the newer UI ([Safari 15 notes](https://developer.apple.com/documentation/safari-release-notes/safari-15-release-notes)).
- **Detecting standalone mode.** Use `navigator.standalone` (Apple, same guide) or `matchMedia('(display-mode: standalone)')` (iOS 12.2+). Known bug: with `display: "standalone"`, iOS reports `display-mode: fullscreen` = true and `standalone` = false ([webkit.org/b/264218](https://webkit.org/b/264218), via BCD). Check both, or use `navigator.standalone`.
- **Lifecycle.** Since iOS 12.2, Home Screen apps pause in the background instead of relaunching ([Safari 12.1 notes](https://developer.apple.com/documentation/safari-release-notes/safari-12_1-release-notes)). Pause the game on `visibilitychange`.
- **Screen Wake Lock.** Supported since 16.4, but **did not work in Home Screen apps until 18.4** ([Safari 18.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes): "Fixed Wake Lock API for Home Screen Web Apps"; BCD). This is optional, since active touch keeps the screen awake anyway.

### 2.3 Orientation

- The manifest `orientation` member is not supported, and `screen.orientation.lock()` is not supported (BCD, `api.ScreenOrientation.lock` → `false`; open request [webkit.org/b/257695](https://bugs.webkit.org/show_bug.cgi?id=257695)).
- Read-only `screen.orientation.type`/`angle`/`onchange` have been available since 16.4 ([Safari 16.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes)). The iPad's natural orientation reports as `landscape-primary` since 17 ([Safari 17 notes](https://developer.apple.com/documentation/safari-release-notes/safari-17-release-notes)).
- **So the Arena must handle both portrait and landscape**, or show a "turn the iPad" overlay. The child can still lock rotation from Control Center.

### 2.4 Getting it onto a friend's iPad

*Added 2026-12-01.*

- **No one-tap install.** There's no link format that adds a site to the Home Screen, and a page can't open the Add to Home Screen sheet. Safari has "no install prompt … either automatic or site-initiated" ([webkit.org/b/193959](https://bugs.webkit.org/show_bug.cgi?id=193959), 2019 WebKit comment, *(excerpt)*). Chromium's `beforeinstallprompt` event isn't supported.
- **The Web Install API won't help soon.** Chromium is testing and shipping `navigator.install()` and an `<install>` element ([Chrome, Installing web applications](https://developer.chrome.com/docs/modern-web-guidance/guides/pwa/install-web-app)). WebKit "remains opposed to the addition of the Install APIs and `<install>` element" (Marcos Caceres, Apple, [public-webapps, May 2026](https://lists.w3.org/Archives/Public/public-webapps/2026AprJun/0010.html) *(excerpt)*). WebKit has argued that the browser's own UI is enough, so a page doesn't need an install method, much as there's no bookmark method ([webkit.org/b/198673](https://bugs.webkit.org/show_bug.cgi?id=198673), 2023, *(excerpt)*). That same bug asks for a way to feature-detect "Add to Home Screen" so a page can tailor its instructions. No such API exists yet.
- **Other browsers work too.** Since iPadOS 16.4, third-party browsers can offer "Add to Home Screen" in their Share menu ([WebKit, "WebKit Features in Safari 16.4"](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/) *(excerpt)*). A family that uses Chrome or Edge isn't stuck, but the Share button sits in a different place in each browser.
- **Configuration profiles: don't.** A `.mobileconfig` file with a Web Clip payload can put an icon on the Home Screen ([Apple, WebClip payload](https://developer.apple.com/documentation/devicemanagement/webclip)). It's meant for managed devices. A downloaded profile still has to be installed in Settings, and the warning screens along the way would worry another parent. It's not worth it for a game.
- **Recommended flow.**
  1. Share a short link, or show a QR code that the other parent scans with the iPad camera. It opens in their default browser.
  2. When `isHomeScreenApp()` is false (see §2.2's detection notes), the start screen shows a small card for grown-ups: *"Tap Share (□↑), then **Add to Home Screen**, then **Add**. Then open Snakes from the Home Screen."* On iPadOS 26+, the "Open as Web App" toggle is on by default (§2.2), so there's nothing else to change.
  3. Offer "Just play here" so the card never blocks play. Never show it in the middle of a game. Its tap targets stay inside the page, in keeping with the "nothing that leads outside the game" point in `player-reviews.md`.
  4. The first launch from the Home Screen should happen online, so the web app's own service worker can cache the game (§3).
- **Why it's worth the nudge.** A Home Screen copy escapes the 7-day deletion (§4.2) and gets full-screen standalone mode (§2.2). A Safari-tab copy keeps a separate best score from the Home Screen copy (§3).

```js
function isHomeScreenApp() {
  return navigator.standalone === true ||
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: fullscreen)').matches; // webkit.org/b/264218; never true in a Safari tab
}
```

### 2.5 Sharing skins by link

*Added 2026-12-01.* The idea is that a kid shares a custom skin with a friend as a link, usually over iMessage. The skin data is in the link itself. This is for fun, not security.

- **A link can't reach an installed web app directly.**
  - On iPadOS, a tapped link opens in the default browser, even when the site is already on the Home Screen. `launch_handler` (choosing how links open an installed app) is not supported (BCD).
  - The web app can't appear in the Share sheet either: `share_target` is not supported (BCD; [webkit.org/b/194593](https://webkit.org/b/194593)). Neither is `registerProtocolHandler` or the manifest's `protocol_handlers` (BCD).
  - The Safari tab and the web app share no storage (§3), so a skin opened in Safari can't be written into the web app's storage, next to its best score.
- **Sending works.** `navigator.share()` has been supported since 12.2 (BCD), so the game can hand a skin link to the Share sheet and on to Messages. Only receiving is hard.
- **Receiving into an installed copy: paste.** The web app has one "Get a skin" box that accepts a whole link or a bare code. A "Paste skin" button calls `navigator.clipboard.readText()` on the tap (13.4+, BCD). iPadOS then shows a small "Paste" bubble to confirm, and the page receives the link *(tested on 26.5, Test 3)*. The shortest path skips Safari entirely: in Messages, long-press the link → Copy, then open Snakes → Paste skin.
- **Receiving into a new install: the link doubles as the installer.** *(Tested on iPadOS 26.5: works, fully only without a manifest. See the results below.)*
  - If the Home Screen icon saves the page's current URL as its launch URL, then a friend who opens a skin link in Safari and adds it to the Home Screen gets the skin on first launch, with no copy and paste.
  - More usefully, the Safari tab can keep its own address up to date with `history.replaceState`, so the URL always holds everything worth keeping: the received skin, plus any best score or skins the friend made while playing in the tab. Whatever is in the URL when they add it to the Home Screen comes along. This fixes the "two separate best scores" problem in §4.4, but only at install time.
  - **Which URL iPadOS saves is undocumented, and reports disagree.**
    - Some say Safari saves the current page URL, query string included. One developer found that a manifest `start_url` overrode it, and removing `start_url` made the query string stick ([appsloveworld](https://www.appsloveworld.com/coding/ios/262/iphone-add-to-home-screen-ignores-querystring-parameters), [tutorialpedia](https://www.tutorialpedia.org/blog/can-the-url-for-the-add-to-home-screen-on-iphone-safari-be-customized/)).
    - Others say iOS honours `start_url` ([naildrivin5, 2023](https://naildrivin5.com/blog/2023/08/24/braindump-of-pwa-on-ios.html)). A GitLab report describes a Home Screen icon opening the manifest's fixed page instead of the one that was added ([GitLab #427560](https://gitlab.com/gitlab-org/gitlab/-/issues/427560)).
    - None of these is an Apple source, and the Add to Home Screen code is in Safari, not in open-source WebKit.
    - Both sides agree that **a fixed `start_url` defeats the trick**. When `start_url` is missing, the manifest spec makes the launch URL default to the document URL ([MDN, start_url](https://developer.mozilla.org/docs/Web/Progressive_web_apps/Manifest/Reference/start_url)).
  - **Tested result (iPadOS 26.5, 2026-12-01; table below).**
    - **With a manifest, the launch URL is fixed when the page loads.** A fixed `start_url` always wins. Without `start_url`, the launch URL is the URL the page was *loaded* with, and later `replaceState` changes are ignored. A JS-built manifest that is rebuilt after `replaceState` is ignored as well. *(Inference: Safari reads the manifest once, at load.)*
    - **With no manifest, the launch URL is the page's current URL** at the moment of Add to Home Screen, `replaceState` changes included. It stays the same on every later launch.
    - The fragment survived in every case where the query did.
  - **Recommendation: ship no manifest.** That's the only setup where the Safari tab's latest state (the received skin plus any best score or skins made in the tab) reaches the web app.
    - Apple's tags cover everything the manifest was doing: `apple-touch-icon` for the icon, `apple-mobile-web-app-title` for the name, and `apple-mobile-web-app-capable` so it opens as a web app on iPadOS ≤ 18 (§2.2). On iPadOS 26+ any site opens as a web app by default.
    - What's lost: `id`, `scope`, `theme_color` and installability in Chromium browsers on other platforms. None of these matter for an iPad game.
    - The Safari tab must keep its address current: `replaceState` the fragment whenever the state worth carrying changes. There's no way to know when the Share sheet opens.
    - Fallback if a manifest is ever needed: leave out `start_url`. The shared link's own contents still arrive, but not anything done later in the Safari tab.
  - **Use the fragment.** The test showed the fragment survives wherever the query does. Carry state in `#…`: it's never sent to the server, and the service worker never sees it, so a cache-first worker needs no special handling. Still parse `?s=…` in case some app rewrites the link. If a query does arrive, a cache-first worker would miss on `index.html?s=…`, so have it answer navigation requests (`request.mode === 'navigate'`) with the cached app page.
  - **The launch URL is permanent.** Every cold launch reopens `?s=…`, so the import must be idempotent. Keep a set of hashes of imported payloads, so a skin the kid deleted doesn't come back. Merge rather than overwrite: keep the higher best score and add skins to the collection. Then clear the address with `replaceState`.
- **The landing page can't tell whether the friend already has the game**, since storage is separate. So in a Safari tab it offers both paths: "New to Snakes? Add to Home Screen and this skin comes with it" (§2.4) and "Already have Snakes? Copy, open Snakes, Paste skin".
- **Encoding.** To support more than a few colours: JSON → `CompressionStream('deflate-raw')` (16.4+, BCD) → base64url, with a leading format-version byte. Pixel-art-sized skins should come to a few hundred bytes up to a couple of KB *(estimate)*. That's fine in a URL and in iMessage.
- **Link previews.** iMessage builds its preview by fetching the page. GitHub Pages serves the same static page whatever the query, so every skin link shows the same generic preview. Per-skin preview images would need a server.

**Test page.** The test page is at `research/launch-url-test/`. It has four variants, each a separate web app:

- **A:** `start_url: "./"` (the current baseline)
- **B:** no `start_url`
- **C:** no manifest
- **D:** a JS-built `data:` URL manifest whose `start_url` follows the page (a long shot)

Each page shows the URL it launched with, has buttons that `replaceState` a query and/or fragment, logs every launch in its own storage, and has Copy/Paste buttons. Its index page lists the steps. The pages need to be served from GitHub Pages (or any HTTPS host) and opened on a real iPad.

| Variant | Test 1: `replaceState`, then add — query kept? | Fragment kept? | Same after relaunch? | Test 2: link opened as-is, then add | Notes |
|---|---|---|---|---|---|
| A `start_url: "./"` | No | No | — | No | Fixed `start_url` always wins. |
| B no `start_url` | No | No | — | **Yes** (query + fragment) | Uses the URL the page was loaded with. |
| C no manifest | **Yes** | **Yes** | **Yes** | **Yes** (query + fragment) | Uses the current URL at Add time. |
| D `data:` manifest | No | No | — | **Yes** (query + fragment) | Rebuilt manifest ignored. Can't tell whether the original `data:` manifest was used or the page was treated as having none. |

Tested on iPadOS 26.5, 2026-12-01. Test 3 (paste a copied Messages link into the web app): **works**. The Paste bubble appeared and the page read the link.

---

## 3. Offline play with a service worker

- **Support.** Service workers and the Cache API have been supported on iPadOS since 11.3 (BCD). They work both in Safari and in Home Screen web apps. They are disabled in **Lockdown Mode** ([Safari 16.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes), "Lockdown Mode … Disabled ServiceWorkers"), which is unlikely on a kid's iPad, but means the game must still run with no SW. Recent versions keep fixing SW edge cases (e.g. [Safari 18.4](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes) navigation-preload redirect fix; [Safari 27](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes) static routing API). A plain cache-first SW doesn't depend on any of these.
- **Home Screen apps have their own storage.** Home Screen apps do **not share storage with Safari**, and that includes service worker registrations and caches. WebKit says this is by design: Home Screen apps are "created as isolated entities without shared state with the browser" ([webkit.org/b/181849](https://bugs.webkit.org/show_bug.cgi?id=181849), WebKit comment 2022, *(excerpt)*). Consequences:
  - The Home Screen app's **first launch must be online** so its own SW can install and pre-cache. A cache built in a Safari tab does not carry over. *(Inference from the isolation; verify on device.)*
  - The best score saved in Safari does **not** carry over to the Home Screen app (see §4).
- **GitHub Pages subpath** (`https://djspoons.github.io/snakes/`):
  - GitHub Pages serves over HTTPS, which service workers require.
  - Put `sw.js` in the `/snakes/` folder and register it relatively with `navigator.serviceWorker.register('./sw.js')`. "The default `scope` for a service worker registration is the directory where the service worker script is located", and a broader scope needs the `Service-Worker-Allowed` header ([MDN register()](https://github.com/mdn/content/blob/main/files/en-us/web/api/serviceworkercontainer/register/index.md)). `/snakes/` is exactly the scope needed, so no header is required. That matters because GitHub Pages doesn't let a site set custom response headers (not verified from GitHub's docs here; docs.github.com was unreachable).
  - In `manifest.webmanifest`, use relative `"start_url": "./"` and `"scope": "./"`. These resolve against the manifest URL. Make sure `start_url` is pre-cached exactly as requested (`/snakes/` vs `/snakes/index.html`). **Superseded by §2.5:** ship no manifest, so that skin links can double as the installer. The launch URL then carries state in its fragment, which the service worker never sees.
  - **Shared origin.** Every project site of the `djspoons` account shares the single origin `djspoons.github.io`. Storage quota and eviction apply per *origin* ([MDN, Storage quotas and eviction criteria](https://github.com/mdn/content/blob/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md): "apply to an entire origin, even if this origin is used to run several websites, such as `https://example.com/site1/` and `https://example.com/site2/`"). So:
    - Namespace `localStorage` keys (e.g. `snakes.bestScore`).
    - Name caches with a `snakes-` prefix, and only delete your own caches in `activate`.
  - Throwaway prototypes at other subpaths would share this origin too.
- **Quota.** Not a concern for a small game. Since Safari 17, an origin can use up to about 60% of disk in browser apps. A Home Screen web app gets the same origin quota as the browser app ([MDN, as above](https://github.com/mdn/content/blob/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md), summarising [WebKit "Updates to Storage Policy"](https://webkit.org/blog/14403/updates-to-storage-policy/); [Safari 17 notes](https://developer.apple.com/documentation/safari-release-notes/safari-17-release-notes): "Added support for calculating quota based on disk space"). `navigator.storage.estimate()` has been available since 17.
- **Note.** Service worker registrations are *script-writable storage*, so in a Safari tab they fall under the same 7-day rule as `localStorage` (§4). After a long break the Safari-tab copy may need to go online once to re-cache. The Home Screen copy is exempt.

---

## 4. Persistence of the best score

### 4.1 Which API

`localStorage` (iOS 3.2+) is enough for one number. IndexedDB (iOS 8+) adds nothing here. Both are "script-writable storage" and get the same eviction treatment, and WebKit evicts a whole origin at once ([MDN](https://github.com/mdn/content/blob/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md): "all of its data, not parts of it, is deleted at the same time").

### 4.2 The 7-day cap (Intelligent Tracking Prevention)

- **Origin.** WebKit announced it in March 2020 with Safari 13.1 / iOS 13.4 ([WebKit blog, "Full Third-Party Cookie Blocking and More", 2020-03-24](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) *(excerpt)*): ITP deletes "all of a website's script-writable storage after seven days of Safari use without user interaction on the site". It covers IndexedDB, LocalStorage, media keys, SessionStorage and service worker registrations.
- **When it applies.**
  - Only when cross-site tracking prevention is on, which is Safari's default.
  - The clock counts **days the person uses Safari**, not calendar days.
  - It resets on **user interaction** (a tap or click) with the site.
  - Playing the game counts as interaction. The risk is a child who stops playing for a while but keeps using Safari for other things.
  - MDN summary: "If an origin has no user interaction, such as click or tap, in the last seven days of browser use, its data created from script will be deleted. Cookies set by server are exempt" ([MDN](https://github.com/mdn/content/blob/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md), "Proactive eviction").
  - `github.io` is on the Public Suffix List, so `djspoons.github.io` counts as its own site for this purpose.
- **Home Screen web apps are exempt.** The same WebKit post was updated to say: "Web applications added to the home screen are not part of Safari and thus have their own counter of days of use" *(excerpt)*. Its author clarified that the 7-day deletion is "for Safari only" ([iTnews coverage](https://www.itnews.com.au/news/apple-cops-flak-for-deleting-local-browser-storage-after-7-days-539833)).
  - A Home Screen app's own counter only advances on days the app is used, and using the app is interaction. So in practice its first-party data isn't deleted.
  - When a 2022 report claimed Home Screen data was deleted ([webkit.org/b/237350](https://bugs.webkit.org/show_bug.cgi?id=237350) *(excerpt)*), a WebKit engineer pointed to the Home Screen exemption.
  - That thread does say **script-set cookies** are capped at 7-day expiry everywhere. That's irrelevant if the score is kept in `localStorage`.
  - No current Apple developer *documentation* page states the exemption, so the evidence is the WebKit blog and bug comments.

### 4.3 `navigator.storage.persist()`

- Supported since iPadOS 15.2. "Complete support for the Storage API" came in 17 ([Safari 17 notes](https://developer.apple.com/documentation/safari-release-notes/safari-17-release-notes)).
- Safari shows **no prompt**. It approves or denies automatically ([MDN](https://github.com/mdn/content/blob/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md)). WebKit "currently grant[s] a request based on heuristics like whether the website is opened as a Home Screen Web App" ([WebKit, "Updates to Storage Policy", 2023](https://webkit.org/blog/14403/updates-to-storage-policy/) *(excerpt)*).
- A persistent origin "might be excluded from eviction", meaning storage-pressure eviction (same post, *(excerpt)*; MDN: storage-pressure eviction "skips over origins that have been granted data persistence").
- **Undocumented.** It is not documented whether `persist()` also exempts a *Safari-tab* origin from the 7-day ITP deletion. Assume it does not.
- Recommendation: call it once at startup. It's harmless, and it's likely granted in Home Screen mode.

### 4.4 Other ways the score can disappear (cannot be prevented)

- The user clears Safari history/website data. This applies to the Safari copy.
- The user deletes the Home Screen icon, which deletes that web app's isolated data (follows from §3's isolation).
- Storage-pressure eviction on a nearly full iPad, for non-persistent origins.
- Safari tab and Home Screen app keep **two separate best scores** (§3). For a kids' game this is acceptable, but tell the parent "add to Home Screen first, then play from there".

---

## 5. Suggested baseline (for the spec)

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Snakes">
<meta name="apple-mobile-web-app-capable" content="yes">  <!-- no manifest on purpose: see §2.5 -->
<link rel="apple-touch-icon" href="apple-touch-icon.png"> <!-- 180x180 PNG -->
```

```css
html, body { position: fixed; inset: 0; margin: 0; overflow: hidden;
  touch-action: none; -webkit-user-select: none; user-select: none;
  -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
  overscroll-behavior: none; }
canvas { width: 100%; height: 100%; display: block; touch-action: none; }
/* HUD: padding: max(16px, env(safe-area-inset-top)) ... */
```

JS:

- Pointer Events on the canvas with `setPointerCapture`; treat `pointercancel` like `pointerup`.
- `canvas.addEventListener('touchmove', e => e.preventDefault(), { passive: false })`.
- `document.addEventListener('gesturestart', e => e.preventDefault())`.
- `contextmenu` → `preventDefault()`.
- `navigator.serviceWorker?.register('./sw.js')`.
- `navigator.storage?.persist?.()`.
- `localStorage['snakes.bestScore']`, wrapped in try/catch.
- Pause on `visibilitychange`.
- Re-layout on `resize`.

## 6. Open items to verify on a real iPad

1. Whether a left-edge swipe can navigate back inside a Home Screen web app when the game never adds history.
2. Whether the Home Screen app's first launch requires network (expected yes, given storage isolation), and that offline relaunch works afterwards.
3. Root rubber-band with the CSS above on the oldest iPadOS the family's iPads run, since the Safari 26.4 `overflow:hidden` gesture fix suggests older versions may leak.
4. `navigator.storage.persisted()` result in Safari tab vs Home Screen mode.
5. The §2.4 install hint: whether the Share-button wording matches the current Safari layout on iPadOS 26/27, and whether `isHomeScreenApp()` is false in Chrome/Edge tabs and true after adding to the Home Screen from them.
6. ~~The §2.5 launch-URL question.~~ Answered on iPadOS 26.5 (§2.5 table). Test 3 (paste) also passed. Still open: does variant C behave the same on iPadOS 18 or earlier, which a friend's older iPad may run? If it doesn't, the paste box still covers those friends.
