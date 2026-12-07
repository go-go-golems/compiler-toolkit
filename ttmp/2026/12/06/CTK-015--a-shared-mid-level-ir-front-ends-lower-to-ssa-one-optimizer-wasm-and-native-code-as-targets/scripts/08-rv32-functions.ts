// 08-rv32-functions.ts — what named functions become on RV32 (phase 3's size and liveness figures, after CTK-014's
// 41-size-breakdown.ts). The RV32 pipeline of the tree (backend/rv32/compile.ts, every optimization on, as the
// real-world builds use it) is run stage by stage, so the machine IR can be looked at before allocation:
//   - bytes: the function's code in the assembled image (to the next symbol);
//   - the loop heads with the most predecessors (targets of retreating edges in the block order, which is reverse
//     postorder): their predecessors, their block parameters, and the values live through them (live into the head and
//     not its parameters). parameters + live-through = the values live at the head; CTK-014 counted 73 block
//     parameters at luaV_execute's dispatch head, 69 at its opcode loop's head, against clang's 4;
//   - spill and reload values after allocation.
//
//   node --conditions=ctk-source --stack-size=4000 08-rv32-functions.ts TREE FILE --names a,b [--json OUT]
//
// TREE is a checkout of the repository (its apps/wasm and packages/mid are loaded), so one script measures today's
// main (FILE a Wasm binary: ctk-c's tree code generator, or clang's) and this branch (FILE a .mid program,
// apps/c/src/midfile.ts, or a Wasm binary). FILE is only parsed and compiled, never run.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k: string) => {
  const i = argv.indexOf(k);
  return i < 0 ? undefined : argv.splice(i, 2)[1];
};
const names = (opt('--names') ?? '').split(',').filter(Boolean);
const json = opt('--json');
const [tree, file] = argv;
if (!tree || !file || !names.length) {
  process.stderr.write('usage: 08-rv32-functions.ts TREE FILE --names a,b [--json OUT]\n');
  process.exit(2);
}
const load = (p: string) => import(pathToFileURL(resolve(tree, p)).href);
const W = (p: string) => load(`apps/wasm/src/${p}`);
const mid = await load('packages/mid/src/index.ts');
const { legalize } = await W('rv32/legalize.ts');
const { afterLegalize, prepareRv32 } = await W('rv32/prepare.ts');
const { funcSymbol, layout32 } = await W('backend/rv32/abi.ts');
const { makeSelect } = await W('backend/rv32/select.ts');
const { nativeAddresses } = await W('backend/rv32/nataddr.ts');
const { sink } = await W('backend/rv32/sink.ts');
const { nativeBases } = await W('backend/rv32/natbase.ts');
const { nativeIvs } = await W('backend/rv32/nativ.ts');
const { schedule } = await W('backend/rv32/sched.ts');
const { wrapSplit } = await W('backend/rv32/wrapsplit.ts');
const { emitModule } = await W('backend/rv32/module.ts');

type V = { kind: string; args: V[] };
type B = { params: V[]; values(): V[]; succs: B[] };
type F = { name: string; meta: Record<string, unknown>; blocks: B[]; values(): V[] };

// the module and its functions in mid, as compileRv32Mid / compileRv32Image start
let m: any, ir: any;
if (file.endsWith('.mid')) {
  ({ module: m, ir } = mid.readMid(readFileSync(file, 'utf8')));
} else {
  const { decode } = await W('binary.ts');
  const { validate } = await W('validate.ts');
  const { translate } = await W('translate.ts');
  m = decode(new Uint8Array(readFileSync(file)), { features: mid.WASM2 });
  validate(m, mid.WASM2);
  ir = translate(m, mid.WASM2);
}
if (mid.legalizeMid) ir.apply(mid.legalizeMid);
const prep = prepareRv32(ir, {});
const legal = legalize(ir, { verify: false });
afterLegalize(legal, {});
const layout = layout32(m);
const im = m.imports.find((i: any) => i.desc.kind === 'memory');
const minBytes = (im ? im.desc.mem.limits.min : (m.mems[0]?.limits.min ?? 0)) * 65536;
const sel = makeSelect({ meta: ir.meta, layout, sym: funcSymbol, minBytes, checkOpt: prep.checkOpt, fold: true });
const mir = sel.run(legal);
for (const p of [nativeBases, nativeIvs, nativeAddresses, sink, schedule, wrapSplit]) mir.apply(p);

/** the loop heads of f with the most predecessors: [preds, params, live through] */
function heads(f: F): number[][] {
  const order = new Map(f.blocks.map((b, i) => [b, i] as const));
  const preds = new Map<B, number>();
  const isHead = new Set<B>();
  for (const b of f.blocks)
    for (const s of b.succs) {
      preds.set(s, (preds.get(s) ?? 0) + 1);
      if (order.get(s)! <= order.get(b)!) isHead.add(s);
    }
  // liveness: live-in(B) = uses(B) ∪ (live-out(B) − defs(B)); a terminator's edge arguments are uses in its block
  const defs = new Map<B, Set<V>>();
  const liveIn = new Map<B, Set<V>>();
  for (const b of f.blocks) {
    const d = new Set<V>(b.params);
    const u = new Set<V>();
    for (const v of b.values()) {
      for (const a of v.args) if (!d.has(a)) u.add(a);
      d.add(v);
    }
    defs.set(b, d);
    liveIn.set(b, u);
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = f.blocks.length - 1; i >= 0; i--) {
      const b = f.blocks[i];
      const li = liveIn.get(b)!;
      const d = defs.get(b)!;
      for (const s of b.succs)
        for (const v of liveIn.get(s)!)
          if (!d.has(v) && !li.has(v)) {
            li.add(v);
            changed = true;
          }
    }
  }
  return [...isHead]
    .sort((a, b) => preds.get(b)! - preds.get(a)!)
    .slice(0, 3)
    .map(h => [preds.get(h)!, h.params.length, liveIn.get(h)!.size]);
}

const before = new Map<string, Record<string, unknown>>();
for (const n of names) {
  const f = (mir.fns as F[]).find(g => g.name === n);
  if (f) before.set(n, { blocks: f.blocks.length, params: f.blocks.reduce((a, b) => a + b.params.length, 0), loopHeadsPredsParamsThrough: heads(f) });
}
const out = emitModule(m, mir, layout, mid.WASM2, { rvc: true, shareChecks: true });
const syms = ([...out.assembled.symbols] as [string, number][]).sort((a, b) => a[1] - b[1]);
const end = out.assembled.base + out.assembled.size;
const size = new Map<string, number>(syms.map(([s, a], k) => [s, (k + 1 < syms.length ? syms[k + 1][1] : end) - a]));
const rows: Record<string, unknown>[] = [];
for (const n of names) {
  const f = (mir.fns as F[]).find(g => g.name === n);
  if (!f) {
    rows.push({ name: n, missing: true });
    continue;
  }
  const kinds: Record<string, number> = {};
  for (const v of f.values()) kinds[v.kind] = (kinds[v.kind] ?? 0) + 1;
  rows.push({ name: n, bytes: size.get(funcSymbol(f.meta.index)), ...before.get(n), spill: kinds.spill ?? 0, reload: kinds.reload ?? 0 });
}
for (const r of rows) console.log(JSON.stringify(r));
if (json) writeFileSync(json, JSON.stringify({ tree, file, rows }, null, 1));
