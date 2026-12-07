// 01-probe-mid-text.ts — what mid looks like as text (the toolkit's Fn.toString), what provenance a value carries, and
// how long ctk-c takes on a small hosted program in node. Run from the repository root:
//   node --conditions=ctk-source --stack-size=4000 ttmp/.../scripts/01-probe-mid-text.ts
import { compileProgram, wasmBinary } from '@go-go-golems/ctk-c';
import { hosted } from '@go-go-golems/ctk-c/libc';

const src = `#include <stdio.h>
static int sq(int x) { return x * x; }
int sum(int *a, int n) { int s = 0; for (int i = 0; i < n; i++) s += sq(a[i]); return s; }
int main(void) { int a[4] = {1, 2, 3, 4}; printf("%d\\n", sum(a, 4)); return 0; }
`;
let t0 = performance.now();
const r = compileProgram([{ path: '/work/main.c', text: src }], { ...hosted() });
console.log('compile ms', (performance.now() - t0).toFixed(0), 'fns', r.program.ir.fns.length);
console.log(r.program.ir.fns.map((g: any) => g.name).join(' '));
const f = r.program.ir.fns.find((g: any) => /sum/.test(g.name)) ?? r.program.ir.fns[0];
console.log(String(f));
const v = (f as any).values()[3];
console.log('value', String(v), 'history', v.history(), 'trace', String(v.trace?.()));
t0 = performance.now();
const w = wasmBinary(r.program);
console.log('wasm bytes', w.length, 'ms', (performance.now() - t0).toFixed(0));
