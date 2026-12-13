// x64/module.ts — a whole module as GNU assembler text: its functions, the entries the runtime and hosts call (array
// entries for exported functions; optionally SysV symbols for exports with C names, and an init symbol), the constant
// pool, and the module descriptor the runtime instantiates from (native/runtime.h: ctkw_module). The descriptor and
// the context layout are the runtime ABI (../abi.ts).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Fn, Module } from '@go-go-golems/compiler-toolkit';
import { eraseRefinement, funcTypes, importCount } from '@go-go-golems/ctk-mid';
import type { Features, FuncType, Instr, ValType, WasmModule } from '@go-go-golems/ctk-mid';
import { ABI_VERSION, CTX, FUNC, tailAdapterSymbol } from '../abi.ts';
import type { Layout } from '../abi.ts';
import { allocate } from '../common/regalloc.ts';
import type { Allocation } from '../common/regalloc.ts';
import { splitCriticalEdges } from '../common/edges.ts';
import { splitEntry } from './shrink.ts';
import { coalesceSlots } from '../common/slots.ts';
import { now, stopwatch } from '../common/stopwatch.ts';
import { MEMSIZE_REG, emitFunction, R } from './emit.ts';
import type { Target } from '../common/target.ts';
import type { ModuleEmitContext } from './emit.ts';
import { GPRS, x64Target } from './target.ts';
import { FLOAT_ARGS, INT_ARGS } from './ir.ts';
import { clsOfType, resultsInMemory, wordsOf } from './select.ts';

export const CTX_SYMBOL = '__ctkw_ctx';
export const DESC_SYMBOL = 'ctkw_module_desc';
export const funcSymbol = (i: number): string => `__ctkw_f${i}`;
export const tailBodySymbol = (i: number): string => `__ctkw_tail_body${i}`;
export const tailEntries = (m: WasmModule, nImportFuncs: number): Set<number> =>
  new Set(m.codes.flatMap((f, j) => f.body.some(i => i.op === 'return_call' || i.op === 'return_call_indirect') ? [nImportFuncs + j] : []));
export const arraySymbol = (i: number): string => `__ctkw_a${i}`;

/**
 * The symbols a profiler or debugger names a function by (CTK-028): each defined function's name from the module's
 * name section (ctk-c: its C name) as a local alias of funcSymbol(i), with an ELF type and size, so that perf, callgrind
 * and gdb show `R_DrawColumn` rather than `__ctkw_f412`. A name the module's C entry points or the runtime use, a
 * duplicate, or one that is not an assembler identifier gets no alias. `type` is the target's `.type` form.
 */
export function nameSymbols(m: WasmModule, cExports: boolean, type: string, reserved: (string | undefined)[] = []): (i: number) => { pre: string[]; post: string[] } {
  // names the module defines anyway: its C entry points, and `reserved` (the init symbol; PR #24's vault report)
  const taken = new Set<string>([...(cExports ? m.exports.filter(e => e.kind === 'func').map(e => e.name) : []), ...reserved.filter((r): r is string => !!r)]);
  const alias = new Map<number, string>();
  for (const [i, n] of [...m.names].sort((a, b) => a[0] - b[0])) {
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(n) || /^(__ctkw|ctkw_)/.test(n) || taken.has(n)) continue;
    taken.add(n);
    alias.set(i, n);
  }
  return i => {
    const sym = funcSymbol(i);
    const a = alias.get(i);
    return {
      pre: [`  .type ${sym}, ${type}`, ...(a ? [`  .type ${a}, ${type}`, `  .set ${a}, ${sym}`] : [])],
      post: [`  .size ${sym}, . - ${sym}`, ...(a ? [`  .size ${a}, . - ${sym}`] : [])],
    };
  };
}

export interface EmitOptions {
  features: Features;
  x64CallSites?: ModuleEmitContext['callSites'];
  /** SysV symbols for exported functions whose names are C identifiers (register arguments, at most one result) */
  cExports?: boolean;
  /** false: the module was translated for imports that cannot throw (ModuleMeta.importsThrow); the descriptor says so,
   * and the runtime links only host functions to it */
  importsThrow?: boolean;
  /** a symbol `int name(void)` that instantiates the module with no imports (the benchmark driver's bench_init) */
  initSymbol?: string;
  /** a name for messages */
  name?: string;
  /** milliseconds per stage (compileMid's `times`): the module's emitter laps `allocate` (critical edges, the memory-size
   * pin, register allocation, spill slots) and `emit` (the code and the module's text) into it */
  times?: Record<string, number>;
}

export interface FunctionStats {
  name: string;
  values: number;
  alloc: Allocation;
  /** spill slots after coalescing (common/slots.ts; `alloc.slots` is the count before) */
  slots: number;
  /** milliseconds: allocating the function (with its critical edges split and the memory-size pin decided), emitting it */
  ms: { allocate: number; emit: number };
}

const TYPE_CODE: Record<string, number> = { i32: 0x7f, i64: 0x7e, f32: 0x7d, f64: 0x7c, v128: 0x7b, funcref: 0x70, externref: 0x6f, exnref: 0x69 };
const CONST_OP: Record<string, number> = {
  'i32.const': 0x41, 'i64.const': 0x42, 'f32.const': 0x43, 'f64.const': 0x44, 'ref.null': 0xd0, 'ref.func': 0xd2, 'global.get': 0x23,
};
// The all-ones sentinel is emitted verbatim as an assembler word.
const U64_MAX = -1;
/** the op of a v128.const constant expression in the descriptor (runtime.h CTKW_C_V128) */
const V128_CONST_OP = 0xfd;

/** a constant expression as (op, value) */
function constExpr(e: Instr[]): [number, number | bigint] {
  if (e.length !== 1) throw new Error(`constant expressions of ${e.length} instructions are not supported`);
  const i = e[0];
  const op = CONST_OP[i.op];
  if (op === undefined) throw new Error(`not a constant instruction: ${i.op}`);
  switch (i.op) {
    case 'i32.const':
      return [op, (i.value as number) >>> 0];
    case 'i64.const':
      return [op, i.value as bigint];
    case 'f32.const':
      return [op, i.value as number];
    case 'f64.const':
      return [op, i.value as bigint];
    case 'ref.null':
      return [op, 0];
    default:
      return [op, i.x!];
  }
}

/** the target for functions that keep memory 0's size in r14 (not allocatable there) */
const pinnedTarget: Target = {
  ...x64Target,
  classes: [{ name: 'g', regs: GPRS.filter(r => r !== MEMSIZE_REG), scratch: 'r11' }, x64Target.classes[1]],
};
/** a function with v128 values keeps xmm14 as a second scratch register for SIMD sequences (x64/simd.ts) */
const withoutXmm14 = (t: Target): Target => ({
  ...t,
  classes: [t.classes[0], { ...t.classes[1], regs: t.classes[1].regs.filter(r => r !== 'xmm14') }],
});
const simdTarget = withoutXmm14(x64Target),
  simdPinnedTarget = withoutXmm14(pinnedTarget);
const targetOf = (pinned: boolean, simd: boolean): Target => (simd ? (pinned ? simdPinnedTarget : simdTarget) : pinned ? pinnedTarget : x64Target);
export const CHECKS: ReadonlySet<string> = new Set(['memcheck', 'memchecks', 'inbounds', 'brinb']);
/** whether a function has bounds checks in a loop: then it keeps the memory size in a register */
export function checksInLoops(f: Fn<any>): boolean {
  const lp = tk.std.loops(f);
  return (f.values() as AnyValue[]).some(v => CHECKS.has(v.kind) && lp.depthOf(v.block!) > 0);
}

export const weight = (lp: ReturnType<typeof tk.std.loops>, v: AnyValue): number => 10 ** Math.min(lp.depthOf(v.block!), 6);
/** spill code weighted by loop depth (10 per level): what an allocation costs in stores and reloads */
export function spillCost(f: Fn<any>): number {
  const lp = tk.std.loops(f);
  let c = 0;
  for (const v of f.values() as AnyValue[]) if (v.kind === 'spill' || v.kind === 'reload') c += weight(lp, v);
  return c;
}
/** a copy of a function of the machine IR, with its precolored registers (tk.regs is not a side table clone copies) */
export function cloneFn(f: Fn<any>): Fn<any> {
  const g = f.module!.clone().fn(f.name) as Fn<any>;
  const a = [...f.params, ...f.values()] as AnyValue[],
    b = [...g.params, ...g.values()] as AnyValue[];
  a.forEach((v, i) => {
    const r = tk.regs.get(v);
    if (r !== undefined) tk.regs.set(b[i], r);
  });
  return g;
}
/**
 * Whether keeping the memory size in r14 pays: a check in a register instead of with a memory operand saves a load,
 * which is worth less than the spill code one register fewer may cost. Both allocations are tried on copies; the
 * register is pinned when the extra spill code (weighted by loop depth) is at most half the checks' weight.
 */
function pinPays(f: Fn<any>): boolean {
  const lp = tk.std.loops(f);
  let checks = 0;
  for (const v of f.values() as AnyValue[]) if (CHECKS.has(v.kind)) checks += weight(lp, v);
  const pinned = cloneFn(f),
    free = cloneFn(f);
  allocate(pinned, targetOf(true, !!f.meta.v128));
  allocate(free, targetOf(false, !!f.meta.v128));
  return spillCost(pinned) - spillCost(free) <= checks / 2;
}

/** Emit the module: `x64` is the selected machine IR, `m` the decoded module. */
export function emitModule(m: WasmModule, x64: Module<any>, layout: Layout, opts: EmitOptions): { asm: string; stats: FunctionStats[] } {
  const emitter = startModule(m, layout, opts);
  // the machine function of each function index (R8: one map, not a search per function)
  const byIndex = new Map<number, Fn<any>>((x64.fns as Fn<any>[]).map(g => [g.meta.index as number, g]));
  m.funcs.forEach((_, j) => {
    const i = layout.nImportFuncs + j;
    const f = byIndex.get(i);
    if (!f) throw new Error(`no machine function for function ${i}`);
    emitter.emit(f);
  });
  return emitter.finish(m);
}

/** Function labels and constant pools belong to the module. In streaming mode
 * each body can be released after writing its lines, including allocation stats.
 * The final module supplies the data segments, table and initial global values. */
export function startModule(m: WasmModule, layout: Layout, opts: EmitOptions, write?: (lines: string) => void) {
  const text: string[] = [];
  const rodata: string[] = [];
  const relro: string[] = [];
  let labels = 0;
  const fpool = new Map<string, string>();
  const masks = new Map<string, string>();
  const vpool = new Map<string, string>();
  const ctx: ModuleEmitContext = {
    ctx: CTX_SYMBOL,
    callSites: opts.x64CallSites,
    layout,
    fconst(bits, w) {
      const key = `${w}:${BigInt(bits)}`;
      let l = fpool.get(key);
      if (!l) {
        l = `.LCf${fpool.size}`;
        fpool.set(key, l);
        rodata.push(`  .p2align ${w === 32 ? 2 : 3}`, `${l}:`, `  ${w === 32 ? '.long' : '.quad'} ${BigInt(bits)}`);
      }
      return l;
    },
    mask(name) {
      let l = masks.get(name);
      if (!l) {
        l = `.LCm_${name}`;
        masks.set(name, l);
        const v = {
          sign32: ['0x80000000', '0', '0', '0'],
          abs32: ['0x7fffffff', '0xffffffff', '0xffffffff', '0xffffffff'],
          sign64: ['0', '0x80000000', '0', '0'],
          abs64: ['0xffffffff', '0x7fffffff', '0xffffffff', '0xffffffff'],
        }[name];
        if (!v) throw new Error(`no mask ${name}`);
        rodata.push('  .p2align 4', `${l}:`, `  .long ${v.join(', ')}`);
      }
      return l;
    },
    vconst(bytes) {
      const key = bytes.join(',');
      let l = vpool.get(key);
      if (!l) {
        l = `.LCv${vpool.size}`;
        vpool.set(key, l);
        rodata.push('  .p2align 4', `${l}:`, `  .byte ${bytes.join(', ')}`);
      }
      return l;
    },
    rodata: relro,
    label: () => `.Lx${labels++}`,
  };

  const nIF = importCount(m, 'func');
  const fts = funcTypes(m);
  const tails = tailEntries(m, nIF);
  const stats: FunctionStats[] = [];
  const named = nameSymbols(m, !!opts.cExports, '@function', [opts.initSymbol]);
  text.push('  .intel_syntax noprefix', '  .text', `__ctkw_text_start:`);
  const lap = stopwatch(opts.times ?? {});
  const emit = (f: Fn<any>) => {
    const i = f.meta.index as number;
    lap('emit');
    const t0 = now();
    splitCriticalEdges(f);
    const n = f.size;
    const pinMemsize = checksInLoops(f) && pinPays(f);
    if (!pinMemsize) splitEntry(f);
    const wide = !!f.meta.v128;
    const alloc = allocate(f, targetOf(pinMemsize, wide));
    const { slots } = coalesceSlots(f, alloc.slots);
    const t1 = now();
    lap('allocate');
    const { pre, post } = named(i);
    const tail = tails.has(i);
    if (tail) text.push(...pre, ...tailEntry(i, fts[i], layout.funcObj(i)), ...post);
    const body = emitFunction(f, tail ? tailBodySymbol(i) : funcSymbol(i), slots, ctx, wide ? { pinMemsize, wide } : { pinMemsize }).lines;
    // a function's lines one by one: spread, a large function's passed the engine's argument limit (a stack overflow)
    if (!tail) text.push(...pre);
    for (const line of body) text.push(line);
    if (!tail) text.push(...post);
    if (write) {
      write(text.join('\n'));
      text.length = 0;
    } else {
      stats.push({ name: f.name, values: n, alloc, slots, ms: { allocate: t1 - t0, emit: now() - t1 } });
    }
  };

  const finish = (m: WasmModule) => {
    // array entries of exported functions, and the C symbols
    const exported = entryFunctions(m, nIF);
    for (const i of [...exported].sort((a, b) => a - b)) text.push(...arrayEntry(arraySymbol(i), fts[i], tails.has(i) ? tailBodySymbol(i) : funcSymbol(i)));
    for (const [symbol, type] of tailAdapters(m, nIF, fts)) text.push(...arrayEntry(symbol, type));
    if (opts.cExports)
      for (const e of m.exports)
        if (e.kind === 'func' && e.index >= nIF && /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name) && !e.name.startsWith('__ctkw'))
          text.push(...cEntry(e.name, e.index, fts[e.index]));
    if (opts.initSymbol)
      text.push(
        `  .globl ${opts.initSymbol}`,
        `  .type ${opts.initSymbol}, @function`,
        `${opts.initSymbol}:`,
        `  lea rdi, [rip + .Ldesc]`, // a local label: the global symbol could be interposed
        `  jmp ctkw_init_standalone@PLT`,
      );
    text.push(`__ctkw_text_end:`);

    const out = [...text];
    out.push('  .section .rodata', ...rodata);
    out.push('  .section .data.rel.ro,"aw"', '  .p2align 3', ...relro, ...descriptor(m, layout, opts, nIF));
    out.push('  .bss', '  .p2align 6', `${CTX_SYMBOL}:`, `  .zero ${layout.size}`);
    out.push('  .section .note.GNU-stack,"",@progbits', '');
    const asm = out.join('\n');
    lap('emit');
    return { asm, stats };
  };
  return { emit, finish };
}

/** Raw array entries for host calls and potential targets of a direct or indirect tail call. */
export function entryFunctions(m: WasmModule, nIF: number): Set<number> {
  const s = new Set<number>();
  for (const e of m.exports) if (e.kind === 'func' && e.index >= nIF) s.add(e.index);
  if (m.start !== null && m.start >= nIF) s.add(m.start);
  for (const i of tailEntries(m, nIF)) s.add(i);
  const scan = (body: Instr[]) => {
    for (const i of body)
      if ((i.op === 'ref.func' || i.op === 'return_call') && i.x! >= nIF) s.add(i.x!);
  };
  for (const f of m.codes) scan(f.body);
  for (const e of m.elems) e.init.forEach(scan);
  for (const g of m.globals) scan(g.init);
  return s;
}

/** One adapter per statically named import or indirectly selected signature used in tail position. */
export function tailAdapters(m: WasmModule, nImportFuncs: number, funcSignatures: FuncType[]): Map<string, FuncType> {
  const adapters = new Map<string, FuncType>();
  for (const f of m.codes) {
    for (const i of f.body) {
      if (i.op === 'return_call' && i.x! < nImportFuncs)
        adapters.set(tailAdapterSymbol('func', i.x!), funcSignatures[i.x!]);
      if (i.op === 'return_call_indirect')
        adapters.set(tailAdapterSymbol('type', i.x!), m.types[i.x!]);
    }
  }
  return adapters;
}

/** Arguments from slots, results back into them. Without a static target, rsi supplies the function object. */
function arrayEntry(symbol: string, t: FuncType, target?: string): string[] {
  const o: string[] = ['  .p2align 4', `${symbol}:`];
  const e = (s: string) => o.push(`  ${s}`);
  e('push rbp');
  e('mov rbp, rsp');
  e('push rbx');
  e('push r15');
  e('mov rbx, rdi');
  if (target) e(`mov r15, QWORD PTR [rip + ${CTX_SYMBOL} + ${CTX.membase}]`);
  else {
    e(`mov r15, QWORD PTR [rsi + ${FUNC.membase}]`);
    e(`mov r11, QWORD PTR [rsi + ${FUNC.code}]`);
  }
  let gi = 0,
    xi = 0;
  // the slot words to copy to the stack, in order (a stack v128 is two words, as its slots are)
  const stack: number[] = [];
  const loads: string[] = [];
  if (resultsInMemory(t)) loads.push(`mov ${INT_ARGS[gi++]}, rbx`);
  let k = 0;
  for (const ty of t.params) {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) loads.push(`mov ${INT_ARGS[gi++]}, QWORD PTR [rbx + ${8 * k}]`);
    else if (ty === 'v128' && xi < FLOAT_ARGS.length) loads.push(`movdqu ${FLOAT_ARGS[xi++]}, XMMWORD PTR [rbx + ${8 * k}]`);
    else if (cls === 'x' && xi < FLOAT_ARGS.length) loads.push(`movsd ${FLOAT_ARGS[xi++]}, QWORD PTR [rbx + ${8 * k}]`);
    else for (let w = 0; w < wordsOf(ty); w++) stack.push(k + w);
    k += wordsOf(ty);
  }
  const n = Math.ceil((8 * stack.length) / 16) * 16;
  if (n) e(`sub rsp, ${n}`);
  stack.forEach((k, j) => {
    e(`mov rax, QWORD PTR [rbx + ${8 * k}]`);
    e(`mov QWORD PTR [rsp + ${8 * j}], rax`);
  });
  for (const l of loads.reverse()) e(l);
  e(`call ${target ?? 'r11'}`);
  if (t.results.length === 1)
    e(t.results[0] === 'v128' ? 'movdqu XMMWORD PTR [rbx], xmm0' : clsOfType(t.results[0]) === 'x' ? 'movsd QWORD PTR [rbx], xmm0' : 'mov QWORD PTR [rbx], rax');
  e('lea rsp, [rbp - 16]');
  e('pop r15');
  e('pop rbx');
  e('pop rbp');
  e('ret');
  return o;
}

/** Invert arrayEntry at an ordinary Wasm entry whose body can request a tail call. */
function tailEntry(i: number, type: FuncType, funcOffset: number): string[] {
  const out = [`  .p2align 4`, `${funcSymbol(i)}:`];
  const emit = (line: string) => out.push(`  ${line}`);
  const args = type.params.reduce((n, t) => n + wordsOf(t), 0);
  const results = type.results.reduce((n, t) => n + wordsOf(t), 0);
  const bytes = 16 * Math.ceil(Math.max(args, results) / 2);

  emit('push rbp');
  emit('mov rbp, rsp');
  emit('push rbx');
  emit('push r12');
  if (bytes) emit(`sub rsp, ${bytes}`);
  emit('mov rbx, rsp');
  if (resultsInMemory(type)) emit('mov r12, rdi');

  let gi = resultsInMemory(type) ? 1 : 0;
  let xi = 0;
  let stack = 16;
  let slot = 0;
  for (const ty of type.params) {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) {
      emit(`mov QWORD PTR [rbx + ${slot}], ${INT_ARGS[gi++]}`);
      slot += 8;
    } else if (cls === 'x' && xi < FLOAT_ARGS.length) {
      const vector = ty === 'v128';
      emit(`${vector ? 'movdqu XMMWORD' : 'movsd QWORD'} PTR [rbx + ${slot}], ${FLOAT_ARGS[xi++]}`);
      slot += vector ? 16 : 8;
    } else {
      for (let w = 0; w < wordsOf(ty); w++) {
        emit(`mov rax, QWORD PTR [rbp + ${stack}]`);
        emit(`mov QWORD PTR [rbx + ${slot}], rax`);
        stack += 8;
        slot += 8;
      }
    }
  }
  emit(`lea rdi, [rip + ${CTX_SYMBOL} + ${funcOffset}]`);
  emit('mov rsi, rbx');
  emit('call ctkw_tail_invoke@PLT');

  if (resultsInMemory(type)) {
    for (let w = 0; w < results; w++) {
      emit(`mov rax, QWORD PTR [rbx + ${8 * w}]`);
      emit(`mov QWORD PTR [r12 + ${8 * w}], rax`);
    }
  } else if (type.results.length) {
    const t = type.results[0];
    emit(t === 'v128' ? 'movdqu xmm0, XMMWORD PTR [rbx]' : clsOfType(t) === 'x' ? 'movsd xmm0, QWORD PTR [rbx]' : 'mov rax, QWORD PTR [rbx]');
  }
  emit('lea rsp, [rbp - 16]');
  emit('pop r12');
  emit('pop rbx');
  emit('pop rbp');
  emit('ret');
  return out;
}

/** a SysV entry `name` for an export with register arguments and at most one result; null when it has neither */
function cEntry(name: string, i: number, t: FuncType): string[] {
  const g = t.params.filter(p => clsOfType(p) === 'g').length;
  const x = t.params.length - g;
  if (g > INT_ARGS.length || x > FLOAT_ARGS.length || t.results.length > 1) return [];
  const o: string[] = [`  .globl ${name}`, `  .type ${name}, @function`, '  .p2align 4', `${name}:`];
  const e = (s: string) => o.push(`  ${s}`);
  // an i32 from C may have garbage above bit 31; compiled code keeps i32s zero-extended
  let gi = 0;
  for (const p of t.params)
    if (clsOfType(p) === 'g') {
      const r = INT_ARGS[gi++];
      if (p === 'i32') e(`mov ${R(r, 32)}, ${R(r, 32)}`);
    }
  e('push r15');
  e(`mov r15, QWORD PTR [rip + ${CTX_SYMBOL} + ${CTX.membase}]`);
  e(`call ${funcSymbol(i)}`);
  e('pop r15');
  e('ret');
  return o;
}

// ------------------------------------------------------------------ the descriptor

function bytesData(label: string, bytes: Uint8Array | number[]): string[] {
  const o = [`${label}:`];
  const arr = Array.from(bytes);
  for (let i = 0; i < arr.length; i += 32) o.push(`  .byte ${arr.slice(i, i + 32).join(', ')}`);
  return o;
}

export function descriptor(m: WasmModule, layout: Layout, opts: EmitOptions, nIF: number): string[] {
  const o: string[] = [];
  const data: string[] = [];
  let n = 0;
  const lbl = (p: string) => `.Ld_${p}${n++}`;
  const enc = new TextEncoder();
  const str = (s: string): [number, string] => {
    const b = enc.encode(s);
    const l = lbl('s');
    data.push(...bytesData(l, [...b, 0]));
    return [b.length, l];
  };
  const q = (x: number | bigint | string) => `  .quad ${typeof x === 'bigint' ? BigInt.asUintN(64, x) : x}`;

  // types
  const types = lbl('types');
  const typeData: string[] = [`${types}:`];
  for (const t of m.types) {
    const p = lbl('tp'),
      r = lbl('tr');
    data.push(...bytesData(p, t.params.map(x => TYPE_CODE[eraseRefinement(x)]).concat([0])),
      ...bytesData(r, t.results.map(x => TYPE_CODE[eraseRefinement(x)]).concat([0])));
    const canonical = t.canonical === undefined ? 0 : str(t.canonical)[1];
    typeData.push(q(t.params.length), q(t.results.length), q(p), q(r), q(canonical));
  }
  // imports
  const imports = lbl('imports');
  const importData: string[] = [`${imports}:`];
  for (const im of m.imports) {
    const [ml, mp] = str(im.module);
    const [nl, np] = str(im.name);
    const d = im.desc;
    let kind = 0,
      a = 0,
      b = 0,
      c = 0;
    if (d.kind === 'func') a = d.type;
    else if (d.kind === 'table') {
      kind = 1;
      a = TYPE_CODE[d.table.elem];
      b = d.table.limits.min;
      c = d.table.limits.max === undefined ? U64_MAX : d.table.limits.max;
    } else if (d.kind === 'memory') {
      kind = 2;
      b = d.mem.limits.min;
      c = d.mem.limits.max === undefined ? U64_MAX : d.mem.limits.max;
    } else if (d.kind === 'tag') {
      kind = 4;
      a = d.type;
    } else {
      kind = 3;
      a = TYPE_CODE[d.global.type];
      b = d.global.mutable ? 1 : 0;
    }
    importData.push(q(ml), q(mp), q(nl), q(np), q(kind), q(a), q(b), q(c));
  }
  // defined functions
  const code = lbl('code'),
    ftype = lbl('ftype'),
    arrays = lbl('arrays');
  const exported = entryFunctions(m, nIF);
  data.push(`${code}:`, ...m.funcs.map((_, j) => q(funcSymbol(nIF + j))));
  data.push(`${ftype}:`, ...m.funcs.map(t => q(t)));
  data.push(`${arrays}:`, ...m.funcs.map((_, j) => q(exported.has(nIF + j) ? arraySymbol(nIF + j) : 0)));
  // tables, memory, globals
  const tables = lbl('tables');
  data.push(`${tables}:`, ...m.tables.flatMap(t => [q(TYPE_CODE[t.elem]), q(t.limits.min), q(t.limits.max === undefined ? U64_MAX : t.limits.max)]));
  const globals = lbl('globals');
  data.push(`${globals}:`);
  const v128s: string[] = [];
  for (const g of m.globals) {
    // a v128.const initializer is (0xfd, the address of its 16 bytes)
    const init = g.init.length === 1 && g.init[0].op === 'v128.const' ? g.init[0] : null;
    if (init) {
      const l = lbl('v128');
      v128s.push(`${l}:`, `  .byte ${[...(init.value as readonly number[])].join(', ')}`);
      data.push(q(TYPE_CODE[g.type.type]), q(g.type.mutable ? 1 : 0), q(V128_CONST_OP), q(l));
      continue;
    }
    const [op, v] = constExpr(g.init);
    data.push(q(TYPE_CODE[g.type.type]), q(g.type.mutable ? 1 : 0), q(op), q(v));
  }
  const tags = lbl('tags');
  data.push(`${tags}:`, ...m.tags.map(q));
  // exports
  const exports = lbl('exports');
  const exportData: string[] = [`${exports}:`];
  for (const e of m.exports) {
    const [l, p] = str(e.name);
    exportData.push(q(l), q(p), q({ func: 0, table: 1, memory: 2, global: 3, tag: 4 }[e.kind]), q(e.index));
  }
  // element segments
  const elems = lbl('elems');
  const elemData: string[] = [`${elems}:`];
  for (const e of m.elems) {
    const items = lbl('items');
    data.push(`${items}:`);
    for (const x of e.init) {
      const [op, v] = constExpr(x);
      data.push(q(op), q(v));
    }
    const [op, v] = e.offset ? constExpr(e.offset) : [0, 0];
    elemData.push(q({ active: 0, passive: 1, declarative: 2 }[e.mode]), q(e.table), q(op), q(v), q(e.init.length), q(items), q(TYPE_CODE[e.type]));
  }
  // data segments
  const datas = lbl('datas');
  const dataData: string[] = [`${datas}:`];
  for (const d of m.datas) {
    const bytes = lbl('bytes');
    data.push(...bytesData(bytes, d.bytes));
    const [op, v] = d.offset ? constExpr(d.offset) : [0, 0];
    dataData.push(q(d.mode === 'active' ? 0 : 1), q(d.memory), q(op), q(v), q(d.bytes.length), q(bytes));
  }
  const mem = m.mems[0];
  const [nameLen, name] = str(opts.name ?? 'module');
  void nameLen;
  o.push(
    `  .globl ${DESC_SYMBOL}`,
    `  .type ${DESC_SYMBOL}, @object`,
    '  .p2align 3',
    `${DESC_SYMBOL}:`,
    `.Ldesc:`,
    q(ABI_VERSION),
    q(layout.size),
    q(CTX_SYMBOL),
    q(m.types.length),
    q(types),
    q(m.imports.length),
    q(imports),
    q(m.funcs.length),
    q(code),
    q(ftype),
    q(arrays),
    q(m.tables.length),
    q(tables),
    q(m.mems.length),
    q(mem ? mem.limits.min : 0),
    q(mem?.limits.max ?? U64_MAX),
    q(m.globals.length),
    q(globals),
    q(m.exports.length),
    q(exports),
    q(m.elems.length),
    q(elems),
    q(m.datas.length),
    q(datas),
    q(m.start ?? U64_MAX),
    q((opts.features.bulkMemory ? 1 : 0) | (opts.cExports ? 2 : 0) | (opts.importsThrow === false ? 4 : 0)),
    q(layout.importFunc(0)),
    q(layout.table(0)),
    q(layout.global(0)),
    q(layout.typeid(0)),
    q(layout.funcObj(nIF)),
    q('__ctkw_text_start'),
    q('__ctkw_text_end'),
    q(nIF),
    q(importCount(m, 'table')),
    q(importCount(m, 'memory')),
    q(importCount(m, 'global')),
    q(name),
    q(m.tags.length),
    q(tags),
    q(importCount(m, 'tag')),
  );
  return [...o, ...typeData, ...importData, ...exportData, ...elemData, ...dataData, ...data, ...v128s];
}

export type { ValType };
