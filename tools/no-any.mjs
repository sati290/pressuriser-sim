#!/usr/bin/env node
// `npm run typecheck` runs this after tsc: fails if any type in src/ is `any`, written or inferred.
// 1. No `any` written in the sources (comments and strings aside).
// 2. No `any` in the declarations tsc emits for src/ (catches inferred ones, e.g. `new Array(n)`),
//    emitted to a temporary folder that is removed afterwards.
import {readdirSync, readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join, relative} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';

const root = join(import.meta.dirname, '..');
const walk = (d) => readdirSync(d, {withFileTypes: true})
  .flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
const bad = [];
// drop comments and string literals, keeping line breaks so line numbers stay right
const code = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g,
  (m) => m.replace(/[^\n]/g, ' '));
const scan = (file, text) => code(text).split('\n').forEach((l, i) => {
  if (/\bany\b/.test(l)) bad.push(`${relative(root, file)}:${i + 1}: ${text.split('\n')[i].trim()}`);
});

for (const f of walk(join(root, 'src')).filter((f) => f.endsWith('.ts'))) scan(f, readFileSync(f, 'utf8'));

const out = mkdtempSync(join(tmpdir(), 'no-any-'));
try {
  try {
    execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', root, '--noEmit', 'false',
      '--declaration', '--emitDeclarationOnly', '--rootDir', join(root, 'src'), '--outDir', out], {stdio: 'pipe'});
  } catch (e) {
    console.error(String(e.stdout || e.message));
    process.exit(1);
  }
  for (const f of walk(out).filter((f) => f.endsWith('.d.ts'))) {
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (/\bany\b/.test(code(l))) bad.push(`${relative(out, f)} (declaration) ${i + 1}: ${l.trim()}`);
    });
  }
} finally {
  rmSync(out, {recursive: true, force: true});
}

if (bad.length) {
  console.error(`no-any: ${bad.length} use(s) of any:\n` + bad.join('\n'));
  process.exit(1);
}
