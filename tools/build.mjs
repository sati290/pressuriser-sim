#!/usr/bin/env node
// Pack each page into one self-contained HTML file in dist/: the page's module script and everything it
// imports bundled into one inline script (esbuild), the Geist font inlined as base64 woff2 in place of
// the Google Fonts links. The result needs no server and no network: it opens from file:// too.
// The sources are TypeScript; esbuild strips the types (it does not check them: npm run typecheck does).
//
// Usage:  node tools/build.mjs [--out dist] [--no-minify]
// Needs:  npm ci (dev dependencies esbuild and @fontsource-variable/geist).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: a } = parseArgs({ options: {
  out: { type: 'string', default: join(ROOT, 'dist') },
  'no-minify': { type: 'boolean', default: false },
} });
const PAGES = ['index.html', 'pwr.html'];

// Commit for the footer: the first of these that looks like a commit hash (a CI variable can hold a
// branch name instead), else git, else nothing
const isSha = v => /^[0-9a-f]{7,40}$/i.test(v || '');
const sha = ([process.env.WORKERS_CI_COMMIT_SHA, process.env.CF_PAGES_COMMIT_SHA, process.env.GITHUB_SHA].find(isSha) || (() => {
  try { const v = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); return isSha(v) ? v : ''; }
  catch { return ''; }
})()).slice(0, 7);

// Geist, latin and latin-ext subsets (the pages use nothing else), as the family name the CSS asks for
const FONT = join(ROOT, 'node_modules/@fontsource-variable/geist/files');
const fontCSS = [
  ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'],
].map(([sub, range]) => {
  const b64 = readFileSync(join(FONT, `geist-${sub}-wght-normal.woff2`)).toString('base64');
  return `@font-face{font-family:Geist;font-style:normal;font-display:swap;font-weight:100 900;` +
    `src:url(data:font/woff2;base64,${b64}) format('woff2-variations');unicode-range:${range}}`;
}).join('');

const fail = (page, m) => { console.error(`${page}: ${m}`); process.exit(1); };
mkdirSync(a.out, { recursive: true });
for (const page of PAGES) {
  let html = readFileSync(join(ROOT, page), 'utf8');

  // 1. The page script: the one inline <script type="module">, bundled with its imports
  const re = /<script type="module">([\s\S]*?)<\/script>/g, found = [...html.matchAll(re)];
  if (found.length !== 1) fail(page, `expected one <script type="module">, found ${found.length}`);
  const [whole, src] = found[0];
  const r = await build({
    stdin: { contents: src, resolveDir: ROOT, sourcefile: page, loader: 'ts' },
    bundle: true, format: 'esm', target: 'es2022', minify: !a['no-minify'],
    write: false, legalComments: 'none', logLevel: 'warning',
  });
  const js = r.outputFiles[0].text;
  if (/<\/script/i.test(js)) fail(page, 'bundle contains </script');
  html = html.replace(whole, () => `<script type="module">\n${js}</script>`);

  // 2. The font: drop the Google Fonts links, inline the woff2 files
  const links = /<link rel="preconnect" href="https:\/\/fonts\.g[^>]*>\n|<link href="https:\/\/fonts\.googleapis\.com[^>]*>\n/g;
  if ((html.match(links) || []).length !== 3) fail(page, 'Google Fonts links not where expected');
  html = html.replace(links, '').replace('</head>', () => `<style>${fontCSS}</style>\n</head>`);

  // 3. Footer: say which commit was built, beside the version the page script fills in
  if (sha) html = html.replace('<span id="ver">not loaded</span>', m => `${m} · build ${sha}`);

  // Nothing may be fetched from anywhere: no src/href pointing at a file or another host, except links
  // to the other pages, which sit beside this one in dist/
  const ext = html.match(/\s(?:src|href)="(?!#|data:|(?:index|pwr)\.html")[^"]*"/g);
  if (ext) fail(page, `still references ${ext.join(', ')}`);

  writeFileSync(join(a.out, page), html);
  console.log(`${page.padEnd(11)} ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB  (script ${(js.length / 1024).toFixed(0)} KB)`);
}
