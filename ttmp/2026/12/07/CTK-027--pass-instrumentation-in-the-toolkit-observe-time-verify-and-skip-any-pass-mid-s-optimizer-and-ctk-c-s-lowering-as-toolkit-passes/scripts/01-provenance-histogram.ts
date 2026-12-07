// 01-provenance-histogram.ts — who the mid values' histories credit, after ctk-c compiles a small loop that it
// inlines into main and optimizes at -O2 (the design's measurement). Run from the repo root:
//   node --conditions=ctk-source ttmp/2026/12/07/CTK-027--*/scripts/01-provenance-histogram.ts
import { compile } from '@go-go-golems/ctk-c';

const src = `
static int sq(int x) { return x * x; }
int sum(int *a, int n) { int s = 0; for (int i = 0; i < n; i++) s += sq(a[i]) + a[0]; return s; }
int main(void) { int a[8] = {1,2,3,4,5,6,7,8}; return sum(a, 8); }
`;
const r = compile(src, '/t.c');
const counts = new Map<string, number>();
for (const f of r.program.ir.fns)
  for (const b of f.blocks)
    for (const v of b.values())
      for (const h of v.history()) {
        const k = h.replace(/ \S+$/, m => (/^: /.test(m) ? m : m)).replace(/^([^:]+): .*$/, '$1: …');
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
console.log([...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n}\t${k}`).join('\n'));
console.log('functions:', r.program.ir.fns.map(f => f.name).join(' '));
const sum = r.program.ir.fns.find(f => f.name === 'main')!;
for (const v of sum.blocks.flatMap(b => b.values()).filter(v => v.hasResult))
  console.log(`\n${sum.name}: ${String(v)}\n  ` + v.history().join('\n  '));
