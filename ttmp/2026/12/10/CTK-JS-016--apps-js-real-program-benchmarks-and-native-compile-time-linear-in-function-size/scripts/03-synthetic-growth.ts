// 03-synthetic-growth.ts — CTK-JS-016 design evidence: one function of growing size, compiled natively; the time of
// each backend step on it, against its size.
//
//   node --conditions=ctk-source 03-synthetic-growth.ts OUTDIR [--sizes 125,250,…] [--no-ics] [--shape loads|calls]
//
// The function is K statements on one object, each a named load added to a sum and every fourth a named store
// (`loads`), so with inline caches each is a load site with its inline entry and its miss call; `calls` adds a call
// of a small function every fourth statement instead of the store. For each K a program is written to OUTDIR and
// measured by 01-native-compile-phases.ts (--no-cc), with the backend patched by 02-prof-instrumentation.patch;
// the row is the function's record (fns and backendPerFn of `big`). Prints a table and writes OUTDIR/growth.json.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const out = args[0];
const opt = (n: string): string | undefined => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const sizes = (opt('--sizes') ?? '125,250,500,1000,2000,4000').split(',').map(Number);
const ics = !args.includes('--no-ics');
const shape = opt('--shape') ?? 'loads';
mkdirSync(out, { recursive: true });

function program(k: number): string {
  const lines = ['function small(x) { return (x * 3 + 1) | 0; }', 'function big(o) {', '  let s = 0;'];
  for (let i = 0; i < k; i++) {
    lines.push(`  s = (s + o.p${i % 8}) | 0;`);
    if (i % 4 === 3) lines.push(shape === 'calls' ? `  s = small(s);` : `  o.p${(i + 1) % 8} = s & 255;`);
  }
  lines.push('  return s;', '}');
  lines.push('const o = { p0: 1, p1: 2, p2: 3, p3: 4, p4: 5, p5: 6, p6: 7, p7: 8 };');
  lines.push('let t = 0;', 'for (let r = 0; r < 3; r++) t = (t + big(o)) | 0;', 'console.log(t);');
  return lines.join('\n') + '\n';
}

const rows: Record<string, number | string>[] = [];
for (const k of sizes) {
  const file = join(out, `big-${shape}-${k}.js`);
  writeFileSync(file, program(k));
  const json = join(out, `big-${shape}-${k}${ics ? '' : '-noics'}.json`);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', join(HERE, '01-native-compile-phases.ts'), file, '--no-cc', '--out', json, ...(ics ? [] : ['--no-ics'])], { stdio: ['ignore', 'ignore', 'inherit'] });
  const r = JSON.parse(readFileSync(json, 'utf8'));
  // the function itself: `big#direct` (the largest of big's versions)
  const f = r.fns.filter((x: { name: string }) => x.name.startsWith('big')).sort((a: { values: number }, b: { values: number }) => b.values - a.values)[0];
  const per = (list: { fn: string; pass: string; self: number; size: number }[], pass: string) => list.filter(x => x.fn === f.name && x.pass === pass);
  const sum = (xs: { self: number }[]) => xs.reduce((n, x) => n + x.self, 0);
  const opt = (pass: string) => sum(per(r.optPerFn, pass));
  // the function's size when mid's optimizer started (its first pass's size)
  const first = r.optPerFn.find((x: { fn: string }) => x.fn === f.name);
  rows.push({ k, midIn: first?.size ?? 0, ...f, 'opt.simplify': opt('simplify'), 'opt.gvn': opt('gvn'), 'opt.licm': opt('licm'), 'opt.inline': opt('inline'), 'legalize-mid': sum(per(r.backendPerFn, 'legalize-mid')), 'select-x64': sum(per(r.backendPerFn, 'select-x64')), optimizeMid: r.stages.optimizeMid, compileMid: r.stages.compileMid });
}
writeFileSync(join(out, `growth-${shape}${ics ? '' : '-noics'}.json`), JSON.stringify(rows, null, 1));
const cols = ['k', 'midIn', 'opt.simplify', 'opt.gvn', 'opt.licm', 'opt.inline', 'optimizeMid', 'compileMid', 'values', 'blocks', 'nodes', 'edges', '#moves', 'rounds', 'spilledNodes', 'legalize-mid', 'select-x64', 'x64.allocate', 'ra.build', 'ra.liveness', 'ra.wl.simplify', 'ra.wl.coalesce', 'ra.wl.selectSpill', 'ra.first(Set)', 'ra.spillRewrite', 'ra.assignColors', 'x64.emitFunction', '#nodeMoves.scan.precolored', '#adjacent.scan', '#coalesce.calls', '#spillParam.blocks'];
console.log(cols.join('\t'));
for (const r of rows) console.log(cols.map(c => (typeof r[c] === 'number' ? Math.round((r[c] as number) * 10) / 10 : (r[c] ?? '-'))).join('\t'));
