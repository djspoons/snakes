# Charm links on Android, and on other iPad browsers

Research for the ticket *Does a Charm link survive installing on Android?* (djspoons/snakes#155, part of #148). Researched 2026-12-09.

**The setup.** A Charm link carries its data in the `#fragment` of a link to the launcher, `game/`. Since #143, a version's page links the launcher's [`manifest.webmanifest`](../src/launcher/manifest.webmanifest) (`"start_url": "./"`, `"scope": "./"`) only in browsers that have `BeforeInstallPromptEvent`, which on Android means Chrome, Edge and Samsung Internet. The iPad gets no manifest, so its Home Screen icon keeps the fragment (#24; [iPad research §2.5](ipad-safari-web-app-limits.md#25-sharing-skins-by-link)). Spec: [§10](../docs/spec/v1.md#10-versions-offline-play-and-updates).

**Source access note.** w3.org, webkit.org and chromium.googlesource.com could not be reached from the research environment. For those sources:

- The W3C manifest spec was read from its source, [w3c/manifest `index.html`](https://github.com/w3c/manifest/blob/1e75ec722aae0c3847b798f212ae6f62e6fcc268/index.html).
- Chromium was read from its GitHub mirror, pinned to [`64fcaab`](https://github.com/chromium/chromium/tree/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4) (main on 2026-12-09). That is the code of a future Chrome, so a shipping Chrome or Samsung Internet may be older. Links below are shortened to the file name and line.
- web.dev prose was read from its source repo, [GoogleChrome/web.dev](https://github.com/GoogleChrome/web.dev), or from search-engine excerpts, marked *(excerpt)*.
- Compatibility facts come from [MDN browser-compat-data 8.1.12](https://www.npmjs.com/package/@mdn/browser-compat-data) (2026-12-03), shortened to "BCD".

Each answer says whether it is **confirmed** by a source, **inferred** from one, or **needs a device test**.

---

## TL;DR for the game

| Question | Answer | Confidence |
|---|---|---|
| Does the installed Android app open with the link's fragment, with today's fixed `start_url: "./"`? | **No.** The launch URL is `game/`, fixed when the app is made. | Confirmed (spec + Chromium code). |
| ...if the manifest leaves out `start_url`? | **Probably yes, but only the fragment the page had when Chrome fetched the manifest**, which is soon after load. Later `replaceState` changes don't count. Frozen into the installed app. | Inferred from Chromium code. Needs a device test. |
| ...with a manifest built for each page (`start_url` carrying the fragment)? | **Probably yes**, if the page swaps the `<link rel="manifest">` before the friend installs. Frozen into the installed app. | Inferred from Chromium code. Needs a device test. |
| Do Chrome and the installed app share storage on Android? | **Yes.** Same profile, same origin, same `localStorage`, IndexedDB and service worker. So a Charm saved in the Chrome tab is already in the installed app. | Confirmed for Chrome (web.dev). Inferred for Samsung Internet. |
| Does a tapped Charm link open in an already-installed app? | **Often, from other apps.** Chrome hands links that arrive from another app to the installed app. Links tapped inside a Chrome page stay in Chrome. | Confirmed in Chromium code. Needs a device test (Messages apps differ). |
| Does tap-to-paste work in the installed Android app? | **Yes, after a one-time permission prompt** ("wants to see text and images copied to the clipboard"). Android 12+ also shows a small "pasted from your clipboard" toast. | Confirmed (BCD, Chromium strings, Android docs) for Chrome and Samsung Internet. The exact prompt in an installed app needs a device test. |
| Do Chrome, Edge and Firefox on the iPad keep the fragment when adding to the Home Screen? | **Unknown.** They use the same WebKit code that inspects the page, so they probably behave like Safari with no manifest, but no source says which URL is saved. | Inferred. Needs a device test. |

**What that means for Charms on Android.** Storage is shared, so on Android the fragment doesn't have to survive installing at all: the page saves the Charm into `localStorage` as soon as it opens in the Chrome tab, and the installed app finds it there. Today's fixed `start_url` is then fine. A friend who already has the app gets the Charm either from the tapped link opening straight in the app, or from the paste box.

---

## 1. Does the launch URL keep the `#fragment`?

### 1.1 What the spec says

- **When `start_url` is missing, the start URL is the document URL.** The spec's processing steps begin "Set *manifest*["start_url"] to *document URL*", then return early if `start_url` doesn't exist, isn't a string or is empty. Nothing removes the fragment from it ([W3C manifest, "Process the `start_url` member"](https://github.com/w3c/manifest/blob/1e75ec722aae0c3847b798f212ae6f62e6fcc268/index.html)). *(Confirmed.)*
- **A given `start_url` is parsed against the manifest URL**, so `"./"` in `game/manifest.webmanifest` is always `game/`, with no fragment. *(Confirmed.)*
- **`id` and `scope` drop the fragment, `start_url` doesn't.** The default `scope` is "the start URL, but with its filename, query, and fragment removed", and the `id` processing removes the fragment (same source). *(Confirmed.)*
- **The spec lets the browser ignore `start_url`.** It is "purely advisory", and a browser "MAY also allow the end-user to modify the URL" (same source). So the spec alone can't promise what an installed app opens.

### 1.2 What Chromium does

- **Missing `start_url` → document URL, fragment kept.** `ManifestParser::ParseStartURL` returns `document_url` when `start_url` is empty ([manifest_parser.cc:863–874](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/third_party/blink/renderer/modules/manifest/manifest_parser.cc#L863-L874)). Only the `id` and `scope` have their fragment removed (lines 859 and 894). *(Confirmed.)*
- **"Document URL" means the page's address when the manifest is fetched,** not when the friend installs. `ManifestManager::FetchManifest` passes `window.Url()` at fetch time, and the parsed result is cached until the `<link rel="manifest">` changes (`DidChangeManifest` clears the cache) ([manifest_manager.cc:178–224](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/third_party/blink/renderer/modules/manifest/manifest_manager.cc#L178-L224)). `window.Url()` follows `history.replaceState`. *(Confirmed in code.)*
- **Chrome fetches the manifest early.** On Android, `AppBannerManager` starts its install check at `DidFinishLoad`, the page's load event, to decide whether to fire `beforeinstallprompt` ([app_banner_manager.cc:718–740](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/banners/app_banner_manager.cc#L718-L740)). So without `start_url`, the start URL is whatever address the page had then: the Charm link as opened, with the version page's `replaceState` to `game/` already applied if it ran before the load event. This is the same as the iPad's variant B in [iPad research §2.5](ipad-safari-web-app-limits.md#25-sharing-skins-by-link). *(Inferred: the exact timing needs a device test.)*
  - Risk: if the version page's `replaceState` ran *after* the fetch, the start URL would be `game/v<N>/…` and the `id` `game/v<N>/`. The installed app would then be pinned to one version and miss updates. Setting `"id": "./"` keeps the identity stable, but not the start URL.
- **Missing `start_url` no longer blocks installing, in current Chromium.** The Android install check uses `InstallableCriteria::kImplicitManifestFieldsHTML` ([app_banner_manager_android.cc:253–262](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/android/app_banner_manager_android.cc#L253-L262)), under which any manifest passes the start-URL check ([installable_evaluator.cc:69–89](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/installable/installable_evaluator.cc#L69-L89)). Only the stricter `kValidManifestWithIcons` criterion still demands a written `start_url`. BCD still notes "`start_url` is required for a web app to be installable" for Chrome and Samsung Internet on Android, which may be out of date or may hold for older versions. *(Conflict between sources. Samsung Internet runs an older Chromium, so it in particular needs a device test: does `beforeinstallprompt` still fire with no `start_url`?)*
- **The installed app takes its URL from the manifest.** When Chrome builds the app, `ShortcutInfo::UpdateFromManifest` sets its URL to `manifest.start_url()` ([shortcut_info.cc:165–168](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/android/shortcut_info.cc#L165-L168)), and that URL goes into the WebAPK request as `start_url` ([webapk_proto_builder.cc:194](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/android/webapk/webapk_proto_builder.cc#L194)). *(Confirmed in code. Whether Google's WebAPK server keeps a fragment in it is not visible: needs a device test.)*
- **A plain Home Screen shortcut uses the page's current address.** If Chrome only makes a shortcut (no manifest, or the friend picks a shortcut), its URL is `GetLastCommittedURL()` ([add_to_homescreen_data_fetcher.cc:54–57](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/android/add_to_homescreen_data_fetcher.cc#L54-L57)), which follows `replaceState` and fragment changes. That shortcut opens in a Chrome tab (spec §10). *(Confirmed in code; that the fragment survives needs a device test.)*

### 1.3 The WebAPK freezes the URL at install time

- **Every launch from the icon opens the start URL baked into the WebAPK.** The installed app's Android manifest holds `org.chromium.webapk.shell_apk.startUrl` ([shell_apk AndroidManifest.xml:154](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/chrome/android/webapk/shell_apk/AndroidManifest.xml#L154)). A launch with no link reads it from there ([HostBrowserLauncherParams.java:96–99](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/chrome/android/webapk/shell_apk/src/org/chromium/webapk/shell_apk/HostBrowserLauncherParams.java#L96-L99)). So a Charm fragment in the start URL comes back on every cold launch, as on the iPad: the import must be idempotent. *(Confirmed.)*
- **A fragment-only change never triggers an update.** Chrome compares the old and new `start_url` with `urlsMatchIgnoringFragments` ([WebApkUpdateManager.java:737–743](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/chrome/android/java/src/org/chromium/chrome/browser/webapps/WebApkUpdateManager.java#L737-L743)). A WebAPK is only regenerated for other changes, and then only while charging and on Wi-Fi ([web.dev, "How Chrome handles updates to the web app manifest"](https://web.dev/articles/manifest-updates) *(excerpt)*). When that happens, the new start URL comes from the manifest fetched inside the app, so a stored Charm fragment would be replaced by whatever the app's address is then. *(Confirmed for the comparison; the replacement is inferred.)*
- **Google asks sites not to put user data in the manifest.** "Don't use the manifest to store user specific identifiers, or other other data that might be customized" ([web.dev, "WebAPKs on Android"](https://github.com/GoogleChrome/web.dev/blob/a64d870f59c25431bbedf0ef06aa635072c43a2e/src/site/content/en/blog/webapks/index.md)). A per-page `start_url` with a Charm in it goes against that advice, though fragment changes alone don't cause updates (above).

### 1.4 A manifest built for each page

- Chromium accepts a `data:` URL manifest and resolves its relative URLs against the document ([manifest_parser.cc:725–731](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/third_party/blink/renderer/modules/manifest/manifest_parser.cc#L725-L731)). A WebAPK still needs `http(s)` URLs for its icons, start URL and scope ([webapps_utils.cc:77–88](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/webapps/browser/android/webapps_utils.cc#L77-L88)), so the icons must stay absolute `https` URLs. *(Confirmed in code.)*
- Changing the `<link rel="manifest">` clears Chrome's cached manifest (§1.2), so a page that rewrites the link whenever its fragment changes could keep the start URL current. Whether the install prompt then uses the new manifest or the one it checked at load is not clear from the code. *(Needs a device test.)*
- Set an explicit `"id": "./"` so every Charm link installs the same app, not a new one each time.

**Recommendation for §1.** Don't try to carry the Charm through the install on Android. Shared storage (§2) does the job without touching #143's manifest, its install prompt or updates. If a device test ever shows a need, try "no `start_url`, explicit `id`" first, and test Samsung Internet's install prompt with it.

---

## 2. Do Chrome and the installed app share storage?

- **Chrome: yes.** "Even though the progressive web app is installed via an APK, Chrome uses the current profile to store any data, and it will not be segregated away. This allows a shared experience between the browser and the installed app. Cookies are shared and active, any client side storage is accessible and the service worker is installed and ready to go." Clearing Chrome's site data clears the app's too ([web.dev, "WebAPKs on Android"](https://github.com/GoogleChrome/web.dev/blob/a64d870f59c25431bbedf0ef06aa635072c43a2e/src/site/content/en/blog/webapks/index.md), updated 2020-10-14). *(Confirmed.)*
- **Same origin is the whole condition.** The tab and the app both run at `djspoons.github.io`, so `localStorage` and IndexedDB are the same store. This is the opposite of the iPad, where the Home Screen app is isolated (iPad research §3).
- **Samsung Internet: probably the same, for its own installs.** A WebAPK records which browser runs it (`runtimeHost`, [shell_apk AndroidManifest.xml:151](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/chrome/android/webapk/shell_apk/AndroidManifest.xml#L151)) and opens inside that browser. Samsung Internet makes WebAPKs only on Galaxy devices; elsewhere it adds a plain shortcut ([Samsung developer forum](https://forum.developer.samsung.com/t/samsung-internet-browser-and-pwa-on-not-samsung-devices/13623)). No Samsung source says the storage is shared. *(Inferred. Needs a device test.)*
- **Only within one browser.** A Charm opened in Samsung Internet is not in an app installed from Chrome, and the other way round. *(Inferred: each browser has its own profile.)*
- **Permissions are shared too.** "Permissions will still be managed through Chrome. Users will see the Chrome prompts to grant permissions" (same web.dev page). So a clipboard permission granted in the tab also holds in the app (§3). *(Confirmed for Chrome.)*

### 2.1 A tapped link can open straight in the installed app

- A WebAPK registers a `VIEW` intent filter for every URL in its scope (`game/`) ([shell_apk AndroidManifest.xml:55–67](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/chrome/android/webapk/shell_apk/AndroidManifest.xml#L55-L67); [web.dev, "WebAPKs on Android"](https://github.com/GoogleChrome/web.dev/blob/a64d870f59c25431bbedf0ef06aa635072c43a2e/src/site/content/en/blog/webapks/index.md)). A launch with a link uses the link's whole address, `intent.getDataString()`, instead of the start URL ([HostBrowserLauncherParams.java:89–95](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/chrome/android/webapk/shell_apk/src/org/chromium/webapk/shell_apk/HostBrowserLauncherParams.java#L89-L95)). *(Confirmed.)*
- Since Android 12, a web link only goes to an app that is verified for the domain; otherwise it goes to the default browser ([Android 12 behaviour changes, "Web intent resolution"](https://developer.android.com/about/versions/12/behavior-changes-all#web-intent-resolution)). WebAPKs aren't verified, so Chrome works around it: when a link arrives from another app and one WebAPK handles it, Chrome launches the WebAPK (crbug.com/1232514, [ExternalNavigationHandler.java:1036–1054](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/external_intents/android/java/src/org/chromium/components/external_intents/ExternalNavigationHandler.java#L1036-L1054)). *(Confirmed in code.)*
- So a friend who already has the game and taps a Charm link in a messaging app will often land in the installed app with the fragment. Some messaging apps open links in an in-app browser tab instead, which may not count as "arriving from another app". *(Needs a device test.)*

---

## 3. Tap-to-paste in the installed Android app

- **Supported.** `navigator.clipboard.readText()`: Chrome for Android 66+, Samsung Internet 9.0+, with the BCD note "The user must grant the `clipboard-read` permission" (BCD `api.Clipboard.readText`). Firefox for Android 125+ shows a paste prompt instead and needs a user gesture. *(Confirmed.)*
- **The prompt.** Chromium asks once per origin with "*site* wants to see text and images copied to the clipboard" ([permissions_android_strings.grd:27–29](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/permissions/android/permissions_android_strings.grd#L27-L29)), the `kClipboard` request type ([request_type.cc](https://github.com/chromium/chromium/blob/64fcaab2d4eb9ce3afd6913dd4e325245f99bfc4/components/permissions/request_type.cc)). Allow is remembered; Block makes every later `readText()` reject. The permission is shared between the tab and the installed app (§2). *(Confirmed for the text. How the prompt looks inside an installed app needs a device test.)*
- **Android's own notice.** On Android 12+, the first read of another app's clip shows a toast: "*APP* pasted from your clipboard" ([Android 12 behaviour changes, "Clipboard access notifications"](https://developer.android.com/about/versions/12/behavior-changes-all#clipboard-access-notifications)). Here *APP* is the browser. *(Confirmed for Android; which app name shows for a WebAPK needs a device test.)*
- **Compared with the iPad.** The iPad shows a small Paste bubble every time and needs no permission (iPad research §2.5). Android asks once, then reads without asking.
- **Fallback.** If the grown-up taps Block, `readText()` rejects. The paste box should then show a text field: a long-press → Paste into a field needs no permission. *(Inferred from how system paste works.)*

---

## 4. Other browsers on the iPad and iPhone

- **How they add to the Home Screen.** Since iOS 16.4, a browser with the web-browser entitlement can offer Add to Home Screen in its Share sheet. To add a web app, it puts its `WKWebView` in the activity items, and "WebKit inspects the website's metadata to decide whether the item represents a bookmark or a web app". `SFAddToHomeScreenActivityItem` (iOS 17.4+) always makes a bookmark when the browser uses WebKit ([Apple, `SFAddToHomeScreenActivityItem`](https://developer.apple.com/documentation/safariservices/sfaddtohomescreenactivityitem)). Each browser had to add the menu item itself. In April 2023 Edge had it and Chrome 112 did not ([tantek.com, 2023](https://tantek.com/2023/114/b1)); Firefox users couldn't find it at first ([firefox-ios discussion #13281](https://github.com/mozilla-mobile/firefox-ios/discussions/13281)). *(Confirmed for the API. Which browsers offer it today is not confirmed from a first-party source.)*
- **Which URL they save is not documented.** Apple's page says only that the item's `url` is "The bookmark's URL". With the `WKWebView` route, the same WebKit code reads the page, so with no manifest it probably saves the web view's current URL, fragment included, as Safari does. *(Inferred. Needs a device test.)*
- **Bookmark or web app.** If WebKit classes the page as a bookmark rather than a web app, the icon opens the link in the default browser. The fragment would still be in the link, but storage would be the browser's, not a web app's. The game's `apple-mobile-web-app-capable` tag should make it a web app. *(Inferred. Needs a device test.)*
- **In the EU** a browser with its own engine uses `getHomeScreenWebAppInfo` and passes its own manifest (same Apple page). Not relevant while every iPad browser here uses WebKit.

---

## 5. Device tests still needed

The existing test pages at `research/launch-url-test/` (variants A–D; see iPad research §2.5) can be reused. On each device, open a test link with a fragment, install, launch from the icon, and note the launch URL.

1. **Android Chrome, variant A (`start_url: "./"`).** Expect: no fragment (confirms §1).
2. **Android Chrome, variant B (no `start_url`).** Does `beforeinstallprompt` fire? Does the installed app open with the fragment the link had? With a later `replaceState` fragment? On every relaunch?
3. **Samsung Internet on a Galaxy device, variants A and B.** Same questions; does it install at all without `start_url`?
4. **Shared storage.** Write a value in the Chrome tab, install, open the app: is it there? Same for Samsung Internet. Write in the app, open the tab.
5. **Tapped link with the app installed.** Tap a Charm link in Google Messages, Samsung Messages and WhatsApp: does it open in the installed app with the fragment, or in Chrome, or in an in-app tab?
6. **Paste in the installed app, Chrome and Samsung Internet.** Which prompt appears, whether a grant in the tab carries over, and the Android 12+ toast.
7. **iPad Chrome, Edge and Firefox.** Add a variant C link (no manifest) to the Home Screen after a `replaceState`: is the fragment kept? Does it open as a web app or in the browser?
