// 24-code-size.ts — code size per function of a wasm module (CTK-014, the coordinator's request about ctk-c's
// sqlite3VdbeExec of more than 1.1 MB on RV32): the function's wasm body (bytes), and what apps/wasm's RV32 backend
// emits for it (instructions; bytes when the function assembles on its own). The RV32 pipeline is compileRv32Image's
// (apps/wasm/src/backend/rv32/compile.ts, every optimization on), repeated here up to emission so that a function
// too large to assemble (a jal out of range) is still measured. Names come from the module's name section.
//   node --conditions=ctk-source --stack-size=4000 24-code-size.ts MODULE.wasm [--names a,b] [--top N] [--json OUT]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const W = (p: string) => import(join(repo, 'apps/wasm/src', p));
const { decode } = await W('binary.ts');
const { validate } = await W('validate.ts');
const { translate } = await W('translate.ts');
const { WASM2, importCount } = await W('module.ts');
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
const { allocate } = await W('backend/common/regalloc.ts');
const { splitCriticalEdges } = await W('backend/common/edges.ts');
const { coalesceSlots } = await W('backend/common/slots.ts');
const { emitFunction } = await W('backend/rv32/emit.ts');
const { rv32Target } = await W('backend/rv32/target.ts');
const { assemble } = await import(join(repo, 'packages/rv32/src/index.ts'));

const argv = process.argv.slice(2);
const opt = (k: string) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
const names = (opt('--names') ?? '').split(',').filter(Boolean);
const top = Number(opt('--top') ?? 10);
const json = opt('--json');
const file = argv[0]!;
const bytes = new Uint8Array(readFileSync(file));

// the module's function names and body sizes, from the binary (sections 10: code, 0 "name")
function leb(b: Uint8Array, i: number): [number, number] { let r = 0, s = 0, x; do { x = b[i++]!; r |= (x & 0x7f) << s; s += 7; } while (x & 0x80); return [r >>> 0, i]; }
const nameOf = new Map<number, string>(); const bodyBytes: number[] = [];
for (let i = 8; i < bytes.length;) {
  const id = bytes[i++]!; let size; [size, i] = leb(bytes, i); const end = i + size;
  if (id === 10) { let n, k = i; [n, k] = leb(bytes, k); for (let j = 0; j < n; j++) { let sz; [sz, k] = leb(bytes, k); bodyBytes.push(sz); k += sz; } }
  if (id === 0) {
    let n, k = i; [n, k] = leb(bytes, k); const nm = new TextDecoder().decode(bytes.subarray(k, k + n)); k += n;
    if (nm === 'name') while (k < end) {
      const sub = bytes[k++]!; let ss; [ss, k] = leb(bytes, k); const send = k + ss;
      if (sub === 1) { let cnt; [cnt, k] = leb(bytes, k); for (let j = 0; j < cnt; j++) { let idx, ln; [idx, k] = leb(bytes, k); [ln, k] = leb(bytes, k); nameOf.set(idx, new TextDecoder().decode(bytes.subarray(k, k + ln))); k += ln; } }
      k = send;
    }
  }
  i = end;
}

const t0 = performance.now();
const m = decode(bytes, { features: WASM2 });
validate(m, WASM2);
const ir = translate(m, WASM2);
const prep = prepareRv32(ir, {});
const legal = legalize(ir, { verify: false });
afterLegalize(legal, {});
const layout = layout32(m);
const im = m.imports.find((i: any) => i.desc.kind === 'memory');
const minBytes = (im ? im.desc.mem.limits.min : (m.mems[0]?.limits.min ?? 0)) * 65536;
const sel = makeSelect({ meta: ir.meta, layout, sym: funcSymbol, minBytes, checkOpt: prep.checkOpt, fold: true });
const mir = sel.run(legal);
for (const p of [nativeBases, nativeIvs, nativeAddresses, sink, schedule, wrapSplit]) mir.apply(p);
const nIF = importCount(m, 'func');
const byIndex = new Map<number, any>(mir.fns.map((g: any) => [g.meta.index as number, g]));
interface Row { index: number; name: string; wasmBytes: number; rv32Insts: number; rv32Bytes: number | null; frame: number }
const rows: Row[] = [];
m.codes.forEach((_: unknown, j: number) => {
  const i = nIF + j;
  const f = byIndex.get(i);
  splitCriticalEdges(f);
  const alloc = allocate(f, rv32Target);
  const { slots } = coalesceSlots(f, alloc.slots);
  const out = emitFunction(f, funcSymbol(i), slots, { layout, shareChecks: true });
  const insts = out.func.code.filter((l: any) => l.op !== undefined).length;
  let b: number | null = null;
  try { b = assemble([out.func], { base: 0x42000000, rvc: true }).size; } catch { b = null; }
  rows.push({ index: i, name: nameOf.get(i) ?? `f${i}`, wasmBytes: bodyBytes[j]!, rv32Insts: insts, rv32Bytes: b, frame: out.frame });
});
const total = { functions: rows.length, wasmBytes: rows.reduce((a, r) => a + r.wasmBytes, 0), rv32Insts: rows.reduce((a, r) => a + r.rv32Insts, 0),
  // the functions assembled one by one (cold code included, RVC on); null when one does not assemble alone
  rv32Bytes: rows.every(r => r.rv32Bytes !== null) ? rows.reduce((a, r) => a + r.rv32Bytes!, 0) : null };
const sorted = [...rows].sort((a, b) => b.rv32Insts - a.rv32Insts);
const result = { module: file, seconds: Math.round((performance.now() - t0) / 1000), total, named: rows.filter(r => names.includes(r.name)), top: sorted.slice(0, top) };
console.log(JSON.stringify(result, null, 1));
if (json) writeFileSync(json, JSON.stringify(result, null, 1));
