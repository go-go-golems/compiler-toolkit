// 06-loop-sizes.ts — CTK-013: the loops of an x86-64 assembler file of the backend (a backward jump to an earlier label
// of the same function), with their instruction counts, the number of iterations' worth of copies (the labels of
// unrolled copies are counted too) and the instructions that mark them (packed or scalar float ops), so before and
// after can be compared loop by loop.
//   node ttmp/.../scripts/06-loop-sizes.ts FILE.s [--grep REGEX] [--min N]
import { readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const file = args[0];
const grep = args.includes('--grep') ? new RegExp(args[args.indexOf('--grep') + 1]) : null;
const min = args.includes('--min') ? +args[args.indexOf('--min') + 1] : 0;
const lines = readFileSync(file, 'utf8').split('\n');
let fn = '';
const labels = new Map<string, number>();
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  const f = /^(__ctkw_\w+|[a-z_]\w*):$/.exec(l);
  if (f) ((fn = f[1]), labels.clear());
  const lab = /^(\.L\w+):$/.exec(l);
  if (lab) labels.set(lab[1], i);
  const j = /^  j\w+ (\.L\w+)$/.exec(l);
  if (j && labels.has(j[1])) {
    const body = lines.slice(labels.get(j[1])!, i + 1).filter(x => /^  [a-z]/.test(x));
    const marks = [...new Set(body.map(x => x.trim().split(/\s+/)[0]).filter(m => /^(mul|add|sub|div)(pd|ps|sd|ss)$|^p(add|mul|sub)/.test(m)))];
    if (body.length < min || (grep && !body.some(x => grep.test(x)))) continue;
    console.log(`${fn} ${j[1]}: ${body.length} instructions, ${body.filter(x => /PTR \[r15/.test(x)).length} memory accesses, ${body.filter(x => /^  lea/.test(x)).length} lea; ${marks.join(' ')}`);
  }
}
