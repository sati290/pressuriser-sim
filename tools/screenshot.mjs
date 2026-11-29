#!/usr/bin/env node
// Render the pages (index.html the BWR, pwr.html the PWR, with their scripts) headless at three widths × light/dark and
// report JS errors / horizontal overflow. Exits 1 if any page has either.
//
// --dist renders the built single-file pages in dist/ (npm run build first) and also opens each one from
// file://, which they must survive with no server and no network.
//
// Usage:  node tools/screenshot.mjs [--dist] [--page index.html|pwr.html] [--wait SECONDS] [--speed 600] [--out shots/] [--chrome PATH]
// Needs:  Playwright for Node with a Chromium it can find: `npm i -D playwright && npx playwright
//         install chromium`, or a global install on NODE_PATH, or --chrome /path/to/chrome.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from './serve.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: a } = parseArgs({ options: {
  wait: { type: 'string', default: '4' },      // seconds to let the sim run before the shot
  speed: { type: 'string', default: '500' },   // which speed button to press (1…1000)
  out: { type: 'string', default: join(ROOT, 'shots') },
  chrome: { type: 'string' },                  // path to a Chrome/Chromium executable
  page: { type: 'string' },                    // one page only (default: both)
  dist: { type: 'boolean', default: false },   // the built pages in dist/
} });

// require() rather than import: ESM resolution ignores NODE_PATH, which is where a global
// Playwright usually lives
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); }
catch { console.error('Playwright not found: npm i -D playwright && npx playwright install chromium'); process.exit(2); }

mkdirSync(a.out, { recursive: true });
// the scripts are ES modules, which browsers won't load from file://, so serve the repo locally
const srv = await serve(0, { quiet: true });
const b = await chromium.launch(a.chrome ? { executablePath: a.chrome } : {});
let ok = true;
for (const page of a.page ? [a.page] : ['index.html', 'pwr.html']) {
const dir = a.dist ? 'dist/' : '';
if (a.dist && !existsSync(join(ROOT, dir, page))) { console.error(`${dir}${page} missing: npm run build first`); process.exit(2); }
const url = `http://127.0.0.1:${srv.address().port}/${dir}${page}`, pre = (a.dist ? 'dist-' : '') + (page === 'index.html' ? '' : page.replace(/\.html$/, '') + '-');
if (a.dist) {
  // from file://, offline: the module must finish (PZready) and the inlined Geist must be the font in use
  const pg = await b.newPage({ offline: true }), errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.goto(pathToFileURL(join(ROOT, dir, page)).href);
  await pg.waitForTimeout(1000);
  const ready = await pg.evaluate('!!window.PZready'), font = await pg.evaluate(() => document.fonts.ready.then(() => [...document.fonts].some(f => f.family.replace(/["']/g, '') === 'Geist' && f.status === 'loaded')));
  if (!ready || !font || errs.length) ok = false;
  console.log(`${(page + ' file://').padEnd(22)} errors=${errs.length ? JSON.stringify(errs) : 'none'}  ready=${ready}  font=${font}`);
  await pg.close();
}
for (const [w, h, name] of [[1400, 1100, 'wide'], [720, 1400, 'mid'], [390, 1600, 'phone']]) {
  for (const theme of ['light', 'dark']) {
    const pg = await b.newPage({ viewport: { width: w, height: h }, colorScheme: theme });
    const errs = [];
    pg.on('pageerror', e => errs.push(String(e)));
    pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(url);
    await pg.click(`#speed [data-speed="${a.speed}"]`);
    await pg.waitForTimeout(+a.wait * 1000);
    const file = `${pre}${name}-${theme}.png`;
    await pg.screenshot({ path: join(a.out, file), fullPage: name !== 'wide' });
    const sw = await pg.evaluate('document.documentElement.scrollWidth');
    const overflow = sw > w;
    if (errs.length || overflow) ok = false;
    console.log(`${file.padEnd(22)} errors=${errs.length ? JSON.stringify(errs) : 'none'}  scrollWidth=${sw}${overflow ? '  OVERFLOW' : ''}`);
    await pg.close();
  }
}
}
await b.close();
srv.close();
process.exit(ok ? 0 : 1);
