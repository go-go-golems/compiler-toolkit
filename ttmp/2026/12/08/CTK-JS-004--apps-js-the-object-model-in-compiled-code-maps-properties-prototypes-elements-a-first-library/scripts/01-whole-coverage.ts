// 04-whole-coverage.ts — CTK-JS-004's coverage measure (copied from CTK-JS-003's scripts/04): every corpus program compiled whole (src/whole.ts), with the
// functions compiled and refused, and the ops that refused them, summed over the corpus.
// Run from apps/js: node --conditions=ctk-source ../../ttmp/.../scripts/04-whole-coverage.ts
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';

const corpus = join(import.meta.dirname, '../../../../../../apps/js/corpus');
let compiled = 0;
let refused = 0;
let whole = 0;
const ops = new Map<string, number>();
for (const file of readdirSync(corpus).filter(f => f.endsWith('.js')).sort()) {
  const base = join(corpus, file.slice(0, -3));
  const { module } = translate(importProgram(readFileSync(`${base}.listing`, 'utf8'), readFileSync(`${base}.js`, 'utf8')));
  const p = compileWhole(module);
  compiled += p.compiled.length;
  refused += p.rejected.size;
  if (!p.rejected.size) whole++;
  for (const why of p.rejected.values()) {
    const op = /(?:^|: )(\S+)(?: \S+)? is not compiled yet/.exec(why)?.[1] ?? why;
    ops.set(op, (ops.get(op) ?? 0) + 1);
  }
  console.log(`${file.padEnd(18)} compiled ${String(p.compiled.length).padStart(3)}  refused ${String(p.rejected.size).padStart(3)}`);
}
console.log(`\n${whole} programs compile whole; functions compiled ${compiled}, refused ${refused}`);
console.log(`refused by: ${[...ops].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
