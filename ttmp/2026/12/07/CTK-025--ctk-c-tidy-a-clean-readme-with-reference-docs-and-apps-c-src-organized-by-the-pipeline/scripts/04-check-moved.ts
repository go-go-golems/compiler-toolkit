// 04-check-moved.ts — CTK-025's split: checks that every line of code of a file before the split is in one of the
// files after it, as often as before. Lines are compared as text, after undoing the split's two edits of a moved
// method (the `this: Class` parameter, the comma after its closing brace) and the `export` it may add to a
// declaration. Imports and comments are left out (a split rewrites the imports and the modules' headers); blank lines
// too. Prints the lines missing after the split, and the count of lines checked.
//
//   node 04-check-moved.ts REV FILE [FILE…]   REV:FILE is the file before the split (git show); FILE… after it

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [rev, before, ...after] = process.argv.slice(2);
const norm = (l: string) =>
  l
    .replace(/\(this: [A-Za-z]+(, |\)|$)/, (_, x: string) => (x === ', ' ? '(' : x === ')' ? '()' : '('))
    .replace(/^ {4}this: [A-Za-z]+,$/, '')
    .replace(/^ {2}\},$/, '  }')
    .replace(/^export (function|const|let|class|type|interface) /, '$1 ')
    .trimEnd();
const keep = (l: string) => {
  const t = l.trim();
  return t !== '' && !t.startsWith('//') && !t.startsWith('/*') && !t.startsWith('*') && !l.startsWith('import ') && !/^ {2}[A-Za-z_$][\w$]*,$/.test(l);
};
const count = (lines: string[]) => {
  const m = new Map<string, number>();
  for (const l of lines.map(norm)) if (keep(l)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
};
const old = count(execFileSync('git', ['show', `${rev}:${before}`], { encoding: 'utf8' }).split('\n'));
const now = count(after.flatMap(f => readFileSync(f, 'utf8').split('\n')));
let missing = 0,
  checked = 0;
for (const [l, n] of old) {
  checked += n;
  const k = now.get(l) ?? 0;
  if (k < n) {
    missing += n - k;
    console.log(`missing ${n - k}×: ${l}`);
  }
}
console.log(`${checked} lines of code checked, ${missing} missing`);
