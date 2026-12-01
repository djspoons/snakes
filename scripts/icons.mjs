// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Renders assets/icons/icon.svg to the PNG icons the Home Screen uses (180 for iOS, 192 and 512 for the manifest).
// The PNGs are committed, so this only needs running again after changing the drawing:  node scripts/icons.mjs
// Uses Playwright's Chromium (a dev dependency; download the browser once with `npx playwright install chromium`).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const svg = readFileSync(new URL('../assets/icons/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: new URL(`../assets/icons/icon-${size}.png`, import.meta.url).pathname });
  await page.close();
}
await browser.close();
console.log('Wrote assets/icons/icon-180.png, icon-192.png and icon-512.png');
