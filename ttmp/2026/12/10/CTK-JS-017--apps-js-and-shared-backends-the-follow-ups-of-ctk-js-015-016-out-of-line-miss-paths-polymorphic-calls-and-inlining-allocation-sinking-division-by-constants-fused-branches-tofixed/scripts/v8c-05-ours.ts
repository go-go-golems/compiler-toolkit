// v8c-05-ours.ts PROGRAM.js PROFILE.json FUNCTION — apps/js's side of analysis/01 for one hot function, compiled as the
// profiled native build compiles it (compileWhole with the profile, tierUpOnEntry off, then mid's optimizer):
//   - tjs's inlining and virtual objects over the program (inline.ts's and virtual.ts's statistics);
//   - the function's tjs: its ops by kind in the speculative region and in the generic region (COLD blocks: the generic
//     region, its resume blocks, the cold fallbacks), and every named access of the speculative region with its
//     inline-cache attributes (inline entries / entries x kinds);
//   - its mid (`F#direct`) after mid's optimizer: values, cold values, the kinds of the hot values, and its calls by
//     callee, hot and cold.
//   cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/v8c-05-ours.ts sched-200000.js sched.prof.json Scheduler.schedule
import { readFileSync } from 'node:fs';
import { COLD, isCold, optimizeMid } from '@go-go-golems/ctk-mid';
import { capture, compileWhole, importProgram, speculateWhole, translate } from '../../../../../../apps/js/src/index.ts';
import { readProfile } from '../../../../../../apps/js/src/profile.ts';

type V = { kind: string; attrs: Record<string, unknown>; ref?: string };
type Blk = { name: string; values(): V[] };
type Fn = { name: string; blocks: Blk[] };
const [file, prof, fn] = process.argv.slice(2);
const c = capture(file!, { timeout: 600000 });
const profile = readProfile(readFileSync(prof!, 'utf8'));
const mod = () => translate(importProgram(c.listing, readFileSync(file!, 'utf8'))).module;
const spec = speculateWhole(mod(), { profile });
const count = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const show = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
console.log(`## tjs over the program`);
console.log(`inlined: ${spec.inlined?.calls} calls, ${spec.inlined?.bytes} bytes of bytecode; refused: ${show(spec.inlined?.refused ?? new Map()) || 'none'}`);
console.log(`virtual objects: ${spec.virtual?.virtual} of ${spec.virtual?.candidates}; real: ${show(spec.virtual?.real ?? new Map()) || 'none'}`);
const f = (spec.tjs.fns as unknown as Fn[]).find(g => g.name === fn)!;
const hot = new Map<string, number>(), cold = new Map<string, number>(), access = new Map<string, number>();
let nh = 0, nc = 0, bh = 0, bc = 0;
for (const b of f.blocks) {
  const isC = COLD.has(b as never);
  if (isC) bc++; else bh++;
  for (const v of b.values()) {
    if (isC) { nc++; count(cold, v.kind); continue; }
    nh++;
    const k = v.kind === 'runtime_call' ? `runtime_call ${v.attrs.builtin}` : v.kind === 'call_direct' ? 'call_direct' : v.kind;
    count(hot, k);
    if (/^named_(load|store)$/.test(v.kind)) count(access, `${v.kind} .${v.attrs.key} [${v.attrs.inline}/${v.attrs.entries}x${v.attrs.kinds}]`);
    if (/^keyed_(load|store)$/.test(v.kind)) count(access, `${v.kind}${v.attrs.doubles ? ' doubles' : ''}`);
  }
}
console.log(`\n## tjs ${fn}: ${nh + nc} values in ${bh + bc} blocks; speculative region ${nh} values in ${bh} blocks, cold ${nc} in ${bc}`);
console.log(`speculative region by kind: ${show(hot)}`);
console.log(`cold by kind: ${show(cold)}`);
console.log(`named and keyed accesses of the speculative region (${[...access.values()].reduce((a, b) => a + b, 0)}):`);
for (const [k, n] of [...access].sort()) console.log(`  ${n}x ${k}`);
const p = compileWhole(mod(), { profile });
const ir = p.ir.clone();
optimizeMid(ir);
const names = (ir.meta as { fnNames: string[] }).fnNames;
const g = (ir.fns as unknown as Fn[]).find(h => h.name === `${fn}#direct`)!;
let values = 0, coldValues = 0;
const kinds = new Map<string, number>(), hotCalls = new Map<string, number>(), coldCalls = new Map<string, number>();
for (const b of g.blocks) {
  const cb = isCold(b as never);
  for (const v of b.values()) {
    values++;
    if (cb) coldValues++;
    else count(kinds, v.kind);
    if (v.kind === 'call' || v.kind === 'call_indirect') count(cb ? coldCalls : hotCalls, v.kind === 'call' ? names[v.attrs.func as number]! : 'call_indirect');
  }
}
console.log(`\n## mid ${fn}#direct after mid's optimizer: ${values} values, ${coldValues} in cold blocks, ${g.blocks.length} blocks`);
console.log(`hot values by kind: ${show(kinds)}`);
console.log(`calls in hot blocks: ${show(hotCalls) || 'none'}`);
console.log(`calls in cold blocks: ${show(coldCalls) || 'none'}`);
