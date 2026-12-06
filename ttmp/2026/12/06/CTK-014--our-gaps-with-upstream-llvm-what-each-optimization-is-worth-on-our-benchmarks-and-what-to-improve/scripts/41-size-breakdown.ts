// 41-size-breakdown.ts — where the RV32 bytes of a function go (CTK-014; the coordinator: "decompose what remains of
// the 5× […] and keep spills and the goto dispatch apart"). For each named function of a wasm module, after
// compileRv32Image's pipeline (as 24-code-size.ts, every optimization on, spill slots coalesced):
//   wasm   body bytes, declared locals, instruction classes (local.get/set/tee, loads, stores, br_table and its labels…)
//   mir    blocks, spill and reload values, spill slots before and after coalescing, the frame; the largest switch
//          (in ctk-c's basic-block scheme: the dispatch) with its cases, its block's parameters and predecessors
//   rv32   every emitted line in one class, with its bytes as the assembler encodes it (rvc on):
//          frame-near (sp-relative loads and stores: spills, reloads, saves, outgoing arguments),
//          frame-far (li t5 + add t5,t5,sp + the access: a slot beyond sp + 2047),
//          dispatch (the jump-table sequence of the largest switch; its table's bytes apart),
//          transitions (the moves and constants just before a jump to the dispatch block, and those jumps),
//          switch (other jump-table sequences), check (fast bounds tests: branches into cold code, s10 arithmetic),
//          moves (mv, fmv.s), constants (li, lui, lla), branches, jumps, calls, memory (other loads and stores),
//          compute (the rest), cold (the out-of-line code: slow bounds paths, trap stubs, prologue copies).
//          Branch and jump sizes depend on relaxation: they get what is left of the assembled size (with alignment).
//   node --conditions=ctk-source --stack-size=4000 41-size-breakdown.ts MODULE.wasm --names a,b [--json OUT] [--no-coalesce]
//   --prepare JSON: prepareRv32's options (e.g. '{"inline":false}': no inlining of small calls in the backend)
//   --no-coalesce: one slot per spilled value, as before the slot coalescing of 949378e (ctk-011/sqlite-lua)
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
const { assemble, form, BRANCHES } = await import(join(repo, 'packages/rv32/src/index.ts'));

const argv = process.argv.slice(2);
const opt = (k: string) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
const names = (opt('--names') ?? '').split(',').filter(Boolean);
const json = opt('--json');
const prepOpts = JSON.parse(opt('--prepare') ?? '{}');
const noCoalesce = argv.includes('--no-coalesce'); if (noCoalesce) argv.splice(argv.indexOf('--no-coalesce'), 1);
const file = argv[0]!;
const bytes = new Uint8Array(readFileSync(file));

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

const m = decode(bytes, { features: WASM2 });
validate(m, WASM2);
const nIF = importCount(m, 'func');
// --tag-locals: each declared local of the named functions starts as TAG + its index instead of zero (a local.set at the
// top of the body; i32 and i64 locals only), so that the parameters fed by a local's initial value name the local
const TAG = 0x7e570000;
const tagLocals = argv.includes('--tag-locals'); if (tagLocals) argv.splice(argv.indexOf('--tag-locals'), 1);
const want = new Map<number, string>();
for (const [i, n] of nameOf) if (names.includes(n)) want.set(i, n);

function wasmStats(j: number) {
  const f = m.codes[j];
  const c: Record<string, number> = {};
  const add = (k: string, n = 1) => void (c[k] = (c[k] ?? 0) + n);
  for (const ins of f.body as { op: string; labels?: number[] }[]) {
    const op = ins.op;
    add('instructions');
    if (op === 'local.get' || op === 'local.set' || op === 'local.tee' || op === 'global.get' || op === 'global.set') add(op);
    else if (/\.load/.test(op)) add('load');
    else if (/\.store/.test(op)) add('store');
    else if (/\.const$/.test(op)) add('const');
    else if (op === 'br_table') { add('br_table'); add('br_table labels', ins.labels!.length + 1); c['largest br_table'] = Math.max(c['largest br_table'] ?? 0, ins.labels!.length + 1); }
    else if (['br', 'br_if', 'call', 'call_indirect', 'memory.copy', 'memory.fill', 'block', 'loop', 'if', 'else', 'end', 'select', 'drop', 'return'].includes(op)) add(op);
    else add('arith/other');
  }
  return { bodyBytes: bodyBytes[j], locals: (f.locals as unknown[]).length, ops: c };
}

if (tagLocals)
  for (const [i] of want) {
    const code = m.codes[i - nIF], np = m.types[m.funcs[i - nIF]]?.params?.length ?? 0;
    const pre: any[] = [];
    (code.locals as string[]).forEach((t, k) => {
      if (t === 'i32') pre.push({ op: 'i32.const', value: TAG + np + k }, { op: 'local.set', x: np + k });
      if (t === 'i64') pre.push({ op: 'i64.const', value: BigInt(TAG + np + k) }, { op: 'local.set', x: np + k });
    });
    code.body = [...pre, ...code.body];
  }
const ir = translate(m, WASM2);
const prep = prepareRv32(ir, prepOpts);
const legal = legalize(ir, { verify: false });
afterLegalize(legal, {});
const layout = layout32(m);
const im = m.imports.find((i: any) => i.desc.kind === 'memory');
const minBytes = (im ? im.desc.mem.limits.min : (m.mems[0]?.limits.min ?? 0)) * 65536;
const sel = makeSelect({ meta: ir.meta, layout, sym: funcSymbol, minBytes, checkOpt: prep.checkOpt, fold: true });
const mir = sel.run(legal);
for (const p of [nativeBases, nativeIvs, nativeAddresses, sink, schedule, wrapSplit]) mir.apply(p);
const byIndex = new Map<number, any>(mir.fns.map((g: any) => [g.meta.index as number, g]));

const R = { zero: 0, ra: 1, sp: 2, s9: 25, s10: 26, s11: 27, t5: 30, t6: 31 };
const COLD = /^(mn|mc|ce|mcopy)\d+$|\.pro$|^trap\d+$/;
const MEMOP = /^(lb|lbu|lh|lhu|lw|flw|sb|sh|sw|fsw)$/;
type Inst = { op: string; rd?: number; rs1?: number; rs2?: number; imm?: number; target?: string; sym?: string; reloc?: string };

const results: any[] = [];
for (const [i, name] of want) {
  const f = byIndex.get(i);
  // the MIR: the largest switch, before allocation splits edges
  let disp: any = null;
  for (const b of f.blocks) {
    const t = b.terminator;
    if (t?.kind === 'switch' && (!disp || t.attrs.cases.length > disp.t.attrs.cases.length)) disp = { b, t };
  }
  // block parameters (SSA phis) before allocation: values that merge at a block, live into it from every predecessor
  const params = (f.blocks as { params: unknown[] }[]).reduce((a, b) => a + b.params.length, 0);
  // redundant parameters (Braun et al. 2013, section 3.2: SCCs of phis with one value from outside): a parameter whose
  // arguments, followed through other parameters (and copies), all come down to one value is that value
  const argsOf = new Map<any, any[]>();
  for (const b of f.blocks as any[]) for (const e of (b.terminator?.edges ?? []) as { block: any; args: any[] }[])
    e.args.forEach((a, i) => { const q = e.block.params[i]; if (!argsOf.has(q)) argsOf.set(q, []); argsOf.get(q)!.push(a); });
  const sources = (p0: any): Set<any> => {
    const seen = new Set<any>([p0]), out = new Set<any>(), stack = [p0];
    while (stack.length) {
      const p = stack.pop();
      for (let a of argsOf.get(p) ?? []) {
        while (a.kind === 'copy' && a.args?.length === 1) a = a.args[0];
        if (argsOf.has(a)) { if (!seen.has(a)) { seen.add(a); stack.push(a); } }
        else out.add(a);
      }
      if (out.size > 1) break;
    }
    return out;
  };
  // the blocks with the most parameters: [parameters, predecessors, the kind of the terminator, its targets]
  const paramBlocks = (f.blocks as any[]).filter(b => b.params.length).sort((a, b) => b.params.length - a.params.length).slice(0, 6)
    .map(b => {
      // what the parameters' values come from outside the parameters: zero (a local read before it is written on some
      // path: Wasm's zero-initialized locals), other constants, or computed values
      const kinds: Record<string, number> = {};
      for (const p of b.params) for (const src of sources(p)) {
        const val = Number(src.attrs?.value ?? NaN);
        const k = src.kind === 'li' ? (val === 0 ? 'zero' : val >= TAG && val < TAG + 65536 ? `local${val - TAG}` : 'const') : src.kind;
        kinds[k] = (kinds[k] ?? 0) + 1;
      }
      const zeroFed = (b.params as any[]).filter(p => [...sources(p)].some(src => src.kind === 'li' && Number(src.attrs?.value ?? NaN) === 0)).length;
      return [b.params.length, b.preds.length, b.terminator?.kind, (b.terminator?.targets ?? []).length, zeroFed, kinds];
    });
  let redundant = 0;
  for (const p of argsOf.keys()) if (sources(p).size <= 1) redundant++;
  const kindsBefore: Record<string, number> = {};
  for (const v of f.values()) kindsBefore[v.kind] = (kindsBefore[v.kind] ?? 0) + 1;
  const dispatchMir = disp ? { cases: disp.t.attrs.cases.length, blockParams: disp.b.params.length, preds: disp.b.preds.length } : null;
  splitCriticalEdges(f);
  const alloc = allocate(f, rv32Target);
  const { slots } = noCoalesce ? { slots: alloc.slots } : coalesceSlots(f, alloc.slots);
  const kinds: Record<string, number> = {};
  for (const v of f.values()) kinds[v.kind] = (kinds[v.kind] ?? 0) + 1;
  const out = emitFunction(f, funcSymbol(i), slots, { layout, shareChecks: true });
  const code = out.func.code as (Inst | { label: string })[];
  let assembled: number | null = null;
  try { assembled = assemble([out.func], { base: 0x42000000, rvc: true }).size; } catch { assembled = null; }

  // classify
  const cls: string[] = new Array(code.length).fill('');
  const isI = (k: number) => k >= 0 && k < code.length && (code[k] as Inst).op !== undefined;
  const I = (k: number) => code[k] as Inst;
  const coldAt = code.findIndex(l => (l as { label?: string }).label !== undefined && COLD.test((l as { label: string }).label));
  const hotEnd = coldAt < 0 ? code.length : coldAt;
  for (let k = hotEnd; k < code.length; k++) cls[k] = 'cold';
  // the jump tables: the largest is the dispatch
  const tables = (out.func.tables ?? []) as { name: string; labels: string[] }[];
  const big = tables.reduce((a, t) => (!a || t.labels.length > a.labels.length ? t : a), null as null | { name: string; labels: string[] });
  let dispatchLabel: string | null = null, lastLabel = '';
  for (let k = 0; k < hotEnd; k++) {
    const l = code[k] as { label?: string };
    if (l.label !== undefined) { if (/^b\d+$/.test(l.label)) lastLabel = l.label; continue; }
    const x = I(k);
    if (x.op === 'lla' && x.sym && /\.jt\d+$/.test(x.sym)) {
      const kind = big && x.sym === big.name && big.labels.length >= 16 ? 'dispatch' : 'switch';
      if (kind === 'dispatch') dispatchLabel = lastLabel;
      for (const d of [-2, -1, 0, 1, 2, 3, 4]) if (isI(k + d)) cls[k + d] = kind;
    }
  }
  for (let k = 0; k < hotEnd; k++) {
    if (!isI(k) || cls[k]) continue;
    const x = I(k);
    if (x.op === 'add' && x.rd === R.t5 && x.rs1 === R.t5 && x.rs2 === R.sp) {
      cls[k] = 'frame-far';
      if (isI(k - 1) && I(k - 1).op === 'li' && I(k - 1).rd === R.t5) cls[k - 1] = 'frame-far';
      if (isI(k + 1) && MEMOP.test(I(k + 1).op) && I(k + 1).rs1 === R.t5) cls[k + 1] = 'frame-far';
    }
  }
  // transitions: jumps to the dispatch block, with the moves and constants right before them
  let transitions = 0;
  if (dispatchLabel)
    for (let k = 0; k < hotEnd; k++) {
      if (!isI(k) || cls[k] || I(k).op !== 'j' || I(k).target !== dispatchLabel) continue;
      transitions++; cls[k] = 'transitions';
      for (let p = k - 1; p >= 0 && isI(p) && !cls[p] && ['mv', 'fmv.s', 'li'].includes(I(p).op); p--) cls[p] = 'transitions';
    }
  for (let k = 0; k < hotEnd; k++) {
    if (!isI(k) || cls[k]) continue;
    const x = I(k), op = x.op;
    if (MEMOP.test(op) && x.rs1 === R.sp) cls[k] = 'frame-near';
    else if (op === 'addi' && x.rd === R.sp) cls[k] = 'frame-near';
    else if ((BRANCHES[op] || op === 'j') && x.target && COLD.test(x.target)) cls[k] = 'check';
    else if (x.rd === R.t6 && (x.rs1 === R.s10 || x.rs1 === R.s9)) cls[k] = 'check';
    else if (op === 'mv' || op === 'fmv.s') cls[k] = 'moves';
    else if (op === 'li' || op === 'lui' || op === 'lla') cls[k] = 'constants';
    else if (BRANCHES[op]) cls[k] = 'branches';
    else if (op === 'j') cls[k] = 'jumps';
    else if (['call', 'tail', 'jal', 'jalr', 'jr', 'ret'].includes(op)) cls[k] = 'calls';
    else if (MEMOP.test(op)) cls[k] = 'memory';
    else cls[k] = 'compute';
  }
  // bytes: the assembler's encoding of every line but the branches and jumps; those share what is left
  const count: Record<string, number> = {}, size: Record<string, number> = {};
  let variable = 0, fixed = 0;
  const variableBy: Record<string, number> = {};
  for (let k = 0; k < code.length; k++) {
    if (!isI(k)) continue;
    const x = I(k), c = cls[k]!;
    count[c] = (count[c] ?? 0) + 1;
    let n: number | null;
    if (BRANCHES[x.op] || x.op === 'j' || x.op === 'jal') n = null;
    else if (x.op === 'call' || x.op === 'tail' || x.op === 'lla') n = 8;
    else if (x.reloc) n = 4;
    else n = (form(x, true) as [number, number][]).reduce((a, [b]) => a + b, 0);
    if (n === null) { variable++; variableBy[c] = (variableBy[c] ?? 0) + 1; }
    else { size[c] = (size[c] ?? 0) + n; fixed += n; }
  }
  const tableBytes = tables.reduce((a, t) => a + 4 * t.labels.length, 0);
  const codeBytes = assembled === null ? null : assembled - tableBytes;
  const perBranch = codeBytes === null || !variable ? 4 : (codeBytes - fixed) / variable;
  for (const [c, n] of Object.entries(variableBy)) size[c] = (size[c] ?? 0) + n * perBranch;
  for (const c of Object.keys(size)) size[c] = Math.round(size[c]!);
  results.push({
    name, index: i, wasm: wasmStats(i - nIF),
    mir: { blocks: f.blocks.length, params, redundantParams: redundant, paramBlocks, values: f.values().length, kindsBefore: Object.fromEntries(Object.entries(kindsBefore).sort((a, b) => b[1] - a[1]).slice(0, 12)), spill: kinds.spill ?? 0, reload: kinds.reload ?? 0, slotsBefore: alloc.slots, slotsAfter: slots, frame: out.frame, dispatch: dispatchMir },
    rv32: { assembled, codeBytes, tableBytes, dispatchTableBytes: big ? 4 * big.labels.length : 0, transitions, bytesPerBranch: Math.round(perBranch * 100) / 100, count, bytes: size },
  });
}
const result = { module: file, prepare: prepOpts, coalesced: !noCoalesce, functions: results };
console.log(JSON.stringify(result, null, 1));
if (json) writeFileSync(json, JSON.stringify(result, null, 1));
