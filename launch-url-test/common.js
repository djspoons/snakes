// Launch-URL test for iPad Home Screen web apps.
// See research/ipad-safari-web-app-limits.md §2.5.
//
// Each variant page sets <html data-variant="A|B|C|D|E">. A–D differ only in
// how (or whether) they declare a web app manifest. E has no manifest and is
// laid out like the game: a launcher at e/ opens the version page e/v1/,
// which replaces its own address with e/ and sets window.launchNote.

(function () {
  const VARIANT = document.documentElement.dataset.variant || '?';
  const LOG_KEY = 'launch-url-test.' + VARIANT + '.log';
  const WORDS = ['tiger', 'lime', 'zigzag', 'comet', 'pickle', 'otter',
    'mango', 'rocket', 'pebble', 'wombat', 'cocoa', 'banjo'];

  const $ = (sel) => document.querySelector(sel);

  function isHomeScreenApp() {
    return navigator.standalone === true ||
      matchMedia('(display-mode: standalone)').matches ||
      matchMedia('(display-mode: fullscreen)').matches; // webkit.org/b/264218
  }

  function readLog() {
    try { return JSON.parse(localStorage.getItem(LOG_KEY)) || []; }
    catch (e) { return []; }
  }

  function writeLog(entries) {
    try { localStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(-20))); }
    catch (e) { /* storage blocked: the log just won't persist */ }
  }

  function addLog(event) {
    const entries = readLog();
    entries.push({
      t: new Date().toLocaleString(),
      event,
      mode: isHomeScreenApp() ? 'web app' : 'browser tab',
      href: location.href,
    });
    writeLog(entries);
    renderLog();
  }

  function navType() {
    const nav = performance.getEntriesByType &&
      performance.getEntriesByType('navigation')[0];
    return nav ? nav.type : 'unknown';
  }

  function params() {
    const q = new URLSearchParams(location.search).get('s');
    const f = new URLSearchParams(location.hash.slice(1)).get('f');
    return { q, f };
  }

  function token() {
    const w = WORDS[Math.floor(Math.random() * WORDS.length)];
    return w + '-' + Math.floor(10 + Math.random() * 90);
  }

  // Variant D: no static manifest; keep a data: URL manifest whose start_url
  // is the current URL, rebuilt after every URL change.
  function refreshDynamicManifest() {
    if (VARIANT !== 'D') return;
    const here = location.href;
    const base = new URL('./', here).href;
    const manifest = {
      name: 'Launch test D',
      short_name: 'Test D',
      display: 'standalone',
      start_url: here,
      scope: base,
      id: base,
    };
    const old = document.querySelector('link[rel="manifest"]');
    if (old) old.remove();
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = 'data:application/manifest+json,' +
      encodeURIComponent(JSON.stringify(manifest));
    document.head.appendChild(link);
    $('#manifest-start').textContent = here;
  }

  function setUrl(kind) {
    const t = token();
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    if (kind === 'both' || kind === 'query') url.searchParams.set('s', 'q-' + t);
    if (kind === 'both' || kind === 'fragment') url.hash = 'f=f-' + t;
    history.replaceState(null, '', url.href);
    refreshDynamicManifest();
    render();
    addLog('replaceState (' + kind + ')');
    const expect = [];
    if (kind === 'both' || kind === 'query') expect.push('query s=q-' + t);
    if (kind === 'both' || kind === 'fragment') expect.push('fragment f=f-' + t);
    $('#next-step').hidden = kind === 'clear';
    $('#expect').textContent = expect.join(' and ') || 'no query or fragment';
  }

  function render() {
    const { q, f } = params();
    const app = isHomeScreenApp();
    document.body.classList.toggle('is-app', app);
    $('#mode').textContent = app ? 'Home Screen web app' : 'Browser tab';
    $('#href').textContent = location.href;
    $('#query').textContent = q ? 's=' + q : 'none';
    $('#fragment').textContent = f ? 'f=' + f : 'none';
    $('#query').className = q ? 'yes' : 'no';
    $('#fragment').className = f ? 'yes' : 'no';
    $('#nav-type').textContent = navType();
    $('#standalone').textContent = String(navigator.standalone);
    $('#dm-standalone').textContent =
      String(matchMedia('(display-mode: standalone)').matches);
    $('#dm-fullscreen').textContent =
      String(matchMedia('(display-mode: fullscreen)').matches);
    $('#ua').textContent = navigator.userAgent;
  }

  function renderLog() {
    const list = $('#log');
    list.textContent = '';
    for (const e of readLog().slice().reverse()) {
      const li = document.createElement('li');
      li.textContent = e.t + ' · ' + e.event + ' · ' + e.mode + ' · ' + e.href;
      list.appendChild(li);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      $('#clip-result').textContent = 'Copied: ' + location.href;
    } catch (e) {
      $('#clip-result').textContent = 'Copy failed: ' + e;
    }
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      let note = '';
      try {
        const u = new URL(text.trim());
        const q = u.searchParams.get('s');
        const f = new URLSearchParams(u.hash.slice(1)).get('f');
        note = ' → parsed query: ' + (q || 'none') + ', fragment: ' + (f || 'none');
      } catch (e) { /* not a URL */ }
      $('#clip-result').textContent = 'Pasted: ' + text + note;
      addLog('paste');
    } catch (e) {
      $('#clip-result').textContent = 'Paste failed: ' + e;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#variant').textContent = VARIANT;
    refreshDynamicManifest();
    render();
    addLog('load (' + navType() + ')' + (window.launchNote ? ' ' + window.launchNote : ''));

    for (const kind of ['both', 'query', 'fragment', 'clear']) {
      const btn = document.querySelector('[data-set="' + kind + '"]');
      if (btn) btn.addEventListener('click', () => setUrl(kind));
    }
    $('#copy').addEventListener('click', copyLink);
    $('#paste').addEventListener('click', paste);
    $('#clear-log').addEventListener('click', () => { writeLog([]); renderLog(); });
  });

  window.addEventListener('pageshow', (e) => { if (e.persisted) addLog('pageshow (from cache)'); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { render(); addLog('became visible'); }
  });
})();
