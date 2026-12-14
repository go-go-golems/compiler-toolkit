// a64/module.ts — a whole module as AArch64 GNU assembler text: its functions, the entries the runtime and hosts call
// (array entries for exported functions; optionally AAPCS64 symbols for exports with C names, and an init symbol),
// the constant pool, and the module descriptor. The descriptor and the context are target-independent data
// (x64/module.ts writes them, with directives GNU as accepts on both targets), so a compiled module looks the same to
// native/runtime.c on either machine.

import type { Fn, Module } from '@go-go-golems/compiler-toolkit';
import { funcTypes, importCount } from '@go-go-golems/ctk-mid';
import type { FuncType, WasmModule } from '@go-go-golems/ctk-mid';
import { CTX, FUNC } from '../abi.ts';
import type { Layout } from '../abi.ts';
import { allocate } from '../common/regalloc.ts';
import { splitCriticalEdges } from '../common/edges.ts';
import { coalesceSlots } from '../common/slots.ts';
import { now, stopwatch } from '../common/stopwatch.ts';
import { CHECKS, CTX_SYMBOL, arraySymbol, checksInLoops, cloneFn, descriptor, funcSymbol, nameSymbols, spillCost, tailBodySymbol, weight } from '../x64/module.ts';
import type { EmitOptions, FunctionStats } from '../x64/module.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { emitFunction, R } from './emit.ts';
import type { ModuleEmitContext } from './emit.ts';
import { a64Target } from './target.ts';
import { FLOAT_ARGS, INT_ARGS, MEMBASE, SRET } from './abi.ts';
import { clsOfType, resultsInMemory, wordsOf } from './select.ts';
import { memImm, movImm } from './imm.ts';

export { funcSymbol };

/**
 * Whether keeping the memory size in x27 pays (x64/module.ts pinPays, the same rule): a check against a register
 * instead of a load saves two instructions (adrp, ldr), worth less than the spill code one register fewer may cost.
 */
function pinPays(f: Fn<any>): boolean {
  const lp = tk.std.loops(f);
  let checks = 0;
  for (const v of f.values() as AnyValue[]) if (CHECKS.has(v.kind)) checks += weight(lp, v);
  const pinned = cloneFn(f),
    free = cloneFn(f);
  allocate(pinned, a64Target(true, !!f.meta.v128));
  allocate(free, a64Target(false, !!f.meta.v128));
  return spillCost(pinned) - spillCost(free) <= checks / 2;
}

/** Emit the module: `mir` is the selected machine IR, `m` the decoded module. */
export function emitModule(m: WasmModule, mir: Module<any>, layout: Layout, opts: EmitOptions): { asm: string; stats: FunctionStats[] } {
  const text: string[] = [];
  const rodata: string[] = [];
  let labels = 0;
  const fpool = new Map<string, string>();
  const vpool = new Map<string, string>();
  const ctx: ModuleEmitContext = {
    ctx: CTX_SYMBOL,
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
    label: () => `.Lx${labels++}`,
  };

  const nIF = importCount(m, 'func');
  const fts = funcTypes(m);
  const tails = opts.entries.tails;
  const stats: FunctionStats[] = [];
  text.push('  .text', `__ctkw_text_start:`);
  const named = nameSymbols(m, !!opts.cExports, '%function', [opts.initSymbol]);
  const lap = stopwatch(opts.times ?? {});
  // the machine function of each function index (R8: one map, not a search per function)
  const byIndex = new Map<number, Fn<any>>((mir.fns as Fn<any>[]).map(g => [g.meta.index as number, g]));
  m.funcs.forEach((_, j) => {
    const i = nIF + j;
    const f = byIndex.get(i);
    if (!f) throw new Error(`no machine function for function ${i}`);
    lap('emit');
    const t0 = now();
    splitCriticalEdges(f);
    const n = f.size;
    const pinMemsize = checksInLoops(f) && pinPays(f);
    const wide = !!f.meta.v128;
    const alloc = allocate(f, a64Target(pinMemsize, wide));
    const { slots } = coalesceSlots(f, alloc.slots);
    const t1 = now();
    lap('allocate');
    const { pre, post } = named(i);
    const tail = tails.has(i);
    if (tail) text.push(...pre, ...tailEntry(i, fts[i], layout.funcObj(i)), ...post);
    const origins: (AnyValue | undefined)[] | undefined = opts.onInstruction ? [] : undefined;
    const body = emitFunction(f, tail ? tailBodySymbol(i) : funcSymbol(i), slots, ctx, { pinMemsize, wide, origins }).lines;
    // a function's lines one by one: spread, a large function's passed the engine's argument limit (a stack overflow)
    if (!tail) text.push(...pre);
    if (origins && opts.onInstruction) {
      const observe = opts.onInstruction;
      origins.forEach((value, line) => { if (value) observe(text.length + line, value); });
    }
    for (const line of body) text.push(line);
    if (!tail) text.push(...post);
    stats.push({ name: f.name, values: n, alloc, slots, ms: { allocate: t1 - t0, emit: now() - t1 } });
  });

  const exported = opts.entries.finish(m);
  for (const i of [...exported].sort((a, b) => a - b)) text.push(...arrayEntry(arraySymbol(i), fts[i], tails.has(i) ? tailBodySymbol(i) : funcSymbol(i)));
  for (const [symbol, type] of opts.entries.adapters) text.push(...arrayEntry(symbol, type));
  if (opts.cExports)
    for (const e of m.exports)
      if (e.kind === 'func' && e.index >= nIF && /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name) && !e.name.startsWith('__ctkw'))
        text.push(...cEntry(e.name, e.index, fts[e.index]));
  if (opts.initSymbol)
    text.push(
      `  .globl ${opts.initSymbol}`,
      `  .type ${opts.initSymbol}, %function`,
      '  .p2align 2',
      `${opts.initSymbol}:`,
      `  adrp x0, .Ldesc`, // a local label: the global symbol could be interposed
      `  add x0, x0, :lo12:.Ldesc`,
      `  b ctkw_init_standalone`,
    );
  text.push(`__ctkw_text_end:`);

  const out = [...text];
  out.push('  .section .rodata', ...rodata);
  out.push('  .section .data.rel.ro,"aw"', '  .p2align 3', ...descriptor(m, layout, opts, nIF, exported));
  out.push('  .bss', '  .p2align 6', `${CTX_SYMBOL}:`, `  .zero ${layout.size}`);
  out.push('  .section .note.GNU-stack,"",%progbits', '');
  const asm = out.join('\n');
  lap('emit');
  return { asm, stats };
}

const ctxLoad = (d: string, off: number): string[] => {
  const s = off ? `${CTX_SYMBOL}+${off}` : CTX_SYMBOL;
  return [`adrp x17, ${s}`, `ldr ${d}, [x17, :lo12:${s}]`];
};

/** Arguments from slots, results back into them. Without a static target, x1 supplies the function object. */
function arrayEntry(symbol: string, t: FuncType, target?: string): string[] {
  const o: string[] = ['  .p2align 4', `${symbol}:`];
  const e = (s: string) => o.push(`  ${s}`);
  e('stp x29, x30, [sp, #-32]!');
  e('mov x29, sp');
  e(`stp x19, ${MEMBASE}, [sp, #16]`);
  e('mov x19, x0');
  if (target) for (const l of ctxLoad(MEMBASE, CTX.membase)) e(l);
  else {
    e(`ldr ${MEMBASE}, [x1, #${FUNC.membase}]`);
    e(`ldr x15, [x1, #${FUNC.code}]`);
  }
  let gi = 0,
    vi = 0;
  const stack: number[] = [];
  const loads: string[] = [];
  if (resultsInMemory(t)) loads.push(`mov ${SRET}, x19`);
  let k = 0;
  // a load of `size` bytes from slot k: an immediate offset when one encodes it (memImm, as emit.ts: scaled, or
  // unscaled as ldur), else the address in x16. A v128 at an odd slot past 255 bytes has neither: after 33 i32
  // parameters it is at [x19, #264] (PR #12 review). x16 is no argument register, and each use is self-contained.
  const slotLoad = (d: string, k: number, size: number): string[] => {
    const off = 8 * k;
    const how = memImm(off, size);
    if (how === 'scaled') return [`ldr ${d}, [x19, #${off}]`];
    if (how === 'unscaled') return [`ldur ${d}, [x19, #${off}]`];
    return [...movImm('x16', off, 64), 'add x16, x19, x16', `ldr ${d}, [x16]`];
  };
  for (const ty of t.params) {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) loads.push(...slotLoad(INT_ARGS[gi++], k, 8));
    else if (ty === 'v128' && vi < FLOAT_ARGS.length) loads.push(...slotLoad(`q${FLOAT_ARGS[vi++].slice(1)}`, k, 16));
    else if (cls === 'v' && vi < FLOAT_ARGS.length) loads.push(...slotLoad(`d${FLOAT_ARGS[vi++].slice(1)}`, k, 8));
    else for (let w = 0; w < wordsOf(ty); w++) stack.push(k + w);
    k += wordsOf(ty);
  }
  const n = Math.ceil((8 * stack.length) / 16) * 16;
  if (n && n < 4096) e(`sub sp, sp, #${n}`);
  else if (n) {
    movImm('x17', n, 64).forEach(e);
    e('sub sp, sp, x17');
  }
  stack.forEach((k, j) => {
    for (const l of slotLoad('x16', k, 8)) e(l);
    const offset = 8 * j;
    if (memImm(offset, 8) === 'scaled') e(`str x16, [sp, #${offset}]`);
    else {
      movImm('x17', offset, 64).forEach(e);
      e('str x16, [sp, x17]');
    }
  });
  for (const l of loads) e(l);
  e(target ? `bl ${target}` : 'blr x15');
  if (t.results.length === 1) e(t.results[0] === 'v128' ? 'str q0, [x19]' : clsOfType(t.results[0]) === 'v' ? 'str d0, [x19]' : 'str x0, [x19]');
  e('mov sp, x29');
  e(`ldp x19, ${MEMBASE}, [sp, #16]`);
  e('ldp x29, x30, [sp], #32');
  e('ret');
  return o;
}

/** Invert arrayEntry at an ordinary Wasm entry whose body can request a tail call. */
function tailEntry(i: number, type: FuncType, funcOffset: number): string[] {
  const out = ['  .p2align 4', `${funcSymbol(i)}:`];
  const emit = (line: string) => out.push(`  ${line}`);
  const access = (op: 'ldr' | 'str', reg: string, base: string, off: number, size = 8) => {
    const mode = memImm(off, size);
    if (mode === 'scaled') emit(`${op} ${reg}, [${base}, #${off}]`);
    else if (mode === 'unscaled') emit(`${op === 'ldr' ? 'ldur' : 'stur'} ${reg}, [${base}, #${off}]`);
    else {
      movImm('x17', off, 64).forEach(emit);
      emit(`add x17, ${base}, x17`);
      emit(`${op} ${reg}, [x17]`);
    }
  };
  const args = type.params.reduce((n, t) => n + wordsOf(t), 0);
  const results = type.results.reduce((n, t) => n + wordsOf(t), 0);
  const bytes = 16 * Math.ceil(Math.max(args, results) / 2);

  emit('stp x29, x30, [sp, #-32]!');
  emit('mov x29, sp');
  emit('stp x19, x20, [sp, #16]');
  if (bytes) {
    movImm('x16', bytes, 64).forEach(emit);
    emit('sub sp, sp, x16');
  }
  emit('mov x19, sp');
  if (resultsInMemory(type)) emit(`mov x20, ${SRET}`);

  let gi = 0;
  let vi = 0;
  let stack = 32;
  let slot = 0;
  for (const ty of type.params) {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) {
      access('str', INT_ARGS[gi++], 'x19', slot);
      slot += 8;
    } else if (cls === 'v' && vi < FLOAT_ARGS.length) {
      const vector = ty === 'v128';
      access('str', `${vector ? 'q' : 'd'}${FLOAT_ARGS[vi++].slice(1)}`, 'x19', slot, vector ? 16 : 8);
      slot += vector ? 16 : 8;
    } else {
      for (let w = 0; w < wordsOf(ty); w++) {
        access('ldr', 'x16', 'x29', stack);
        access('str', 'x16', 'x19', slot);
        stack += 8;
        slot += 8;
      }
    }
  }
  const sym = `${CTX_SYMBOL}+${funcOffset}`;
  emit(`adrp x0, ${sym}`);
  emit(`add x0, x0, :lo12:${sym}`);
  emit('mov x1, x19');
  emit('bl ctkw_tail_invoke');

  if (resultsInMemory(type)) {
    for (let w = 0; w < results; w++) {
      access('ldr', 'x16', 'x19', 8 * w);
      access('str', 'x16', 'x20', 8 * w);
    }
  } else if (type.results.length) {
    const t = type.results[0];
    emit(t === 'v128' ? 'ldr q0, [x19]' : clsOfType(t) === 'v' ? 'ldr d0, [x19]' : 'ldr x0, [x19]');
  }
  emit('mov sp, x29');
  emit('ldp x19, x20, [sp, #16]');
  emit('ldp x29, x30, [sp], #32');
  emit('ret');
  return out;
}

/** an AAPCS64 entry `name` for an export with register arguments and at most one result; none otherwise */
function cEntry(name: string, i: number, t: FuncType): string[] {
  const g = t.params.filter(p => clsOfType(p) === 'g').length;
  const v = t.params.length - g;
  if (g > INT_ARGS.length || v > FLOAT_ARGS.length || t.results.length > 1 || [...t.params, ...t.results].includes('v128')) return [];
  const o: string[] = [`  .globl ${name}`, `  .type ${name}, %function`, '  .p2align 4', `${name}:`];
  const e = (s: string) => o.push(`  ${s}`);
  // an i32 from C may have anything above bit 31 (AAPCS64); compiled code keeps i32s zero-extended
  let gi = 0;
  for (const p of t.params)
    if (clsOfType(p) === 'g') {
      const r = INT_ARGS[gi++];
      if (p === 'i32') e(`mov ${R(r, 32)}, ${R(r, 32)}`);
    }
  e(`stp ${MEMBASE}, x30, [sp, #-16]!`);
  for (const l of ctxLoad(MEMBASE, CTX.membase)) e(l);
  e(`bl ${funcSymbol(i)}`);
  e(`ldp ${MEMBASE}, x30, [sp], #16`);
  e('ret');
  return o;
}
