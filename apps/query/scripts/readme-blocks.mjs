#!/usr/bin/env node
// readme-blocks.mjs — keeps the output blocks and code excerpts of apps/query/README.md true (test/readme.test.ts
// checks them; CTK-003 wrote it as a ticket script, CTK-017 moved it here: no workspace reads ticket folders). Each is a fenced
// block right after a marker comment:
//
//   <!-- q1: <args> -->                           the output (stdout, then stderr) of `npm run q1 -- <args>`, run in
//                                                 apps/query (arguments are split on spaces)
//   <!-- code: <file> <first line as JSON> <n> -->  n lines of apps/query/<file>, from the first line that starts
//                                                 with the given text
//
// Usage: node scripts/readme-blocks.mjs [--write] [<repository root>]
//   without --write, check: print each stale block and exit 1 if any; with --write, rewrite them in place.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const write = args.includes('--write');
const root = resolve(args.find(a => a !== '--write') ?? join(dirname(fileURLToPath(import.meta.url)), '../../..'));
const app = join(root, 'apps/query');
const readmePath = join(app, 'README.md');
const lines = readFileSync(readmePath, 'utf8').split('\n');

function q1(argText) {
  const r = spawnSync(process.execPath, ['--conditions=ctk-source', 'src/cli.ts', ...argText.split(/\s+/).filter(Boolean)], {
    cwd: app,
    encoding: 'utf8',
  });
  if (r.error) throw r.error;
  return (r.stdout + r.stderr).replace(/\s+$/, '');
}
function excerpt(file, first, n) {
  const source = readFileSync(join(app, file), 'utf8').split('\n');
  const at = source.findIndex(l => l.startsWith(first));
  if (at < 0) throw new Error(`${file}: no line starts with ${JSON.stringify(first)}`);
  return source.slice(at, at + n).join('\n');
}

let stale = 0,
  blocks = 0;
const out = [];
for (let i = 0; i < lines.length; i++) {
  out.push(lines[i]);
  const run = lines[i].match(/^<!-- q1: (.*) -->$/);
  const code = lines[i].match(/^<!-- code: (\S+) ("(?:[^"\\]|\\.)*") (\d+) -->$/);
  if (!run && !code) continue;
  blocks++;
  const fence = lines[i + 1];
  if (!fence?.startsWith('```')) throw new Error(`README.md:${i + 2}: a fenced block must follow the marker`);
  let end = i + 2;
  while (end < lines.length && lines[end] !== '```') end++;
  if (end === lines.length) throw new Error(`README.md:${i + 2}: unclosed fence`);
  const current = lines.slice(i + 2, end).join('\n');
  const wanted = run ? q1(run[1]) : excerpt(code[1], JSON.parse(code[2]), Number(code[3]));
  if (current !== wanted) {
    stale++;
    console.log(`README.md:${i + 1}: stale ${run ? `output of q1 ${run[1]}` : `excerpt of ${code[1]}`}`);
  }
  out.push(fence, ...(wanted === '' ? [] : wanted.split('\n')), '```');
  i = end;
}
if (write) {
  writeFileSync(readmePath, out.join('\n'));
  console.log(`${blocks} blocks, ${stale} rewritten`);
} else {
  console.log(`${blocks} blocks, ${stale} stale`);
  if (stale) process.exitCode = 1;
}
