// 02-fix-implicit-any.mjs — one-time helper for the front-end port: reads `tsc` output on stdin and annotates what it
// reports as implicitly `any` (TS7006 parameters, TS7022/TS7034 variables, TS7023 methods) with an explicit `any`.
//
//   npx tsc -p tsconfig.json | node 02-fix-implicit-any.mjs src/frontend/parser.ts
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
const lines = readFileSync(file, 'utf8').split('\n');
const input = readFileSync(0, 'utf8');
const fixes = [];
for (const m of input.matchAll(/\((\d+),(\d+)\): error (TS70(?:06|22|23|34)): (?:Parameter|Variable|'?)'?(\w+)'?/g))
  fixes.push({ line: +m[1] - 1, col: +m[2] - 1, code: m[3], name: m[4] });
// right to left within a line, so earlier columns stay valid
fixes.sort((a, b) => b.line - a.line || b.col - a.col);
const seen = new Set();
for (const f of fixes) {
  const key = `${f.line}:${f.col}`;
  if (seen.has(key)) continue;
  seen.add(key);
  let s = lines[f.line];
  if (f.code === 'TS7023') {
    // a method: `name(params) {` -> `name(params): any {`
    const k = s.indexOf(') {', f.col);
    if (k >= 0) s = s.slice(0, k + 1) + ': any' + s.slice(k + 1);
  } else {
    const id = /^\w+/.exec(s.slice(f.col))?.[0];
    if (!id) continue;
    const end = f.col + id.length;
    const arrow = /^\s*=>/.test(s.slice(end)) && s[f.col - 1] !== '(' && s[f.col - 1] !== ' ' ? false : /^\s*=>/.test(s.slice(end));
    if (arrow && s[f.col - 1] !== '(' && s[f.col - 1] !== ',') s = s.slice(0, f.col) + '(' + id + ': any)' + s.slice(end);
    else s = s.slice(0, end) + ': any' + s.slice(end);
  }
  lines[f.line] = s;
}
writeFileSync(file, lines.join('\n'));
console.log(`${seen.size} fixes`);
