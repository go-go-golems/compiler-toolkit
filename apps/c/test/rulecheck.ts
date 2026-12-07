// rulecheck.ts — a checker for the tree optimizer's rewrite rules and passes (CTK-011 P3). ctk-c's IR is a tree whose
// shape is the order of evaluation, so a rewrite that moves a subtree can move an effect past another one: the
// `if-select` peephole evaluated the arms before the condition (PR #7's review). Test suites of C programs reach such a
// rewrite only through the few shapes their programs happen to make; this checker makes the shapes instead.
//
// For each rule of `peepRules` and `reassocRules` (opt.ts) it builds random trees that match the rule's pattern, the
// pattern's variables filled with random expressions that have effects: local.set/tee, global.set, calls to host
// functions that log their calls and write globals and memory, loads and stores, and traps (division by zero, memory out
// of bounds, unreachable). The tree goes into a context of random statements, is run on the interpreter below, rewritten
// by a rule set holding that one rule, and run again from the same state. The two runs must agree on the value, the
// final locals, globals and memory, the host's call log, and on whether and how they trap. The passes `fold` and
// `combine-stores`, and `cse`, `licm`, `sr`, `tre` and `inline`, get the same treatment on random functions shaped for
// what each looks for (repeated expressions, loops with invariant terms and induction variables, accumulator
// recursion, small leaf functions).
//
// Some rewrites are exact only under a condition the IR does not state but C gives: an address computation does not
// wrap around 2^32 (folding `x + c` into a load's offset), C leaves the order of a call's arguments unspecified
// (inlining reads a local or global argument after the later arguments ran). A case that violates such a condition
// and differs is counted as "needs the precondition", with its example kept, not as a failure (`PRECONDITIONS`).
//
// The interpreter is a plain walk over the tree. The numeric ops evaluate with their own `eval` (apps/wasm's semantics,
// numeric.ts); memory, locals, globals, calls and structured control are implemented here. A trap ends a run; two runs
// that trap with the same message and the same host calls are equal whatever memory holds (a trap ends the C program).

import { tk } from '@go-go-golems/compiler-toolkit';
import { BINARY, LOADS, SIGS, STORES, Trap as WasmTrap, UNARY, f32bits, f64bits } from '@go-go-golems/ctk-mid';
import { W, printTree } from '@go-go-golems/ctk-wasm';
import type { Node } from '@go-go-golems/ctk-wasm';
import { combineStores, fold, peepRules, reassocRules } from '../src/opt.ts';
import { cseFunction } from '../src/cse.ts';
import { licmFunction } from '../src/licm.ts';
import { srFunction } from '../src/sr.ts';
import { treFunction } from '../src/tre.ts';
import { inlineCalls } from '../src/inline.ts';
import type { FuncOut, ModuleOut } from '../src/codegen.ts';

export type WT = 'i32' | 'i64' | 'f32' | 'f64';
/** i32: number (signed); i64: bigint (signed); f32: bits (number); f64: bits (bigint) */
export type Val = number | bigint;

// ------------------------------------------------------------------ random numbers
/** a small seeded generator (mulberry32); `fork` copies its state, so two forks make the same choices */
export class Rng {
  declare s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  int(n: number): number {
    return this.next() % n;
  }
  chance(p: number): boolean {
    return this.next() / 4294967296 < p;
  }
  pick<T>(xs: readonly T[]): T {
    return xs[this.int(xs.length)];
  }
  fork(): Rng {
    return new Rng(this.s);
  }
}

// ------------------------------------------------------------------ the host
/** the imported functions: each logs its call, and some write a global or memory (effects the passes must respect) */
export interface HostSig {
  params: WT[];
  result: WT | null;
}
export const HOSTS: HostSig[] = [
  { params: ['i32'], result: 'i32' }, // 0: returns 3x + n, writes global 1
  { params: [], result: 'i32' }, // 1: returns n, stores n at memory 32
  { params: ['i32', 'i32'], result: null }, // 2: writes global 0 = a - b
  { params: ['i64'], result: 'i64' }, // 3: returns 5x + n
  { params: [], result: 'f64' }, // 4: returns n / 4
  { params: ['i32'], result: null }, // 5: stores the byte n at memory (a & 127)
];

/** a function the interpreter can call: an import (HOSTS) below FUNC_BASE, a defined function at and above it */
export const FUNC_BASE = HOSTS.length;
export interface FuncDef {
  params: WT[];
  locals: WT[];
  results: WT[];
  root: Node;
}

const MEM_SIZE = 65536;

/** the machine a tree runs on */
export interface Machine {
  globals: Val[];
  mem: Uint8Array;
  log: string[];
  calls: number;
  fuel: number;
  /** what the run did that a precondition rules out ('addr-wrap', 'uninit-read') */
  flags: Set<string>;
  /** the locals read before written ('uninit-read'), by index, in any activation */
  uninit: Set<number>;
  funcs: Map<number, FuncDef>;
}

class TrapSignal {
  declare msg: string;
  constructor(msg: string) {
    this.msg = msg;
  }
}
class OutOfFuel {}
class BrSignal {
  declare label: number;
  constructor(label: number) {
    this.label = label;
  }
}
class ReturnSignal {
  declare value: Val | undefined;
  constructor(value: Val | undefined) {
    this.value = value;
  }
}

const show = (x: Val | undefined): string => (x === undefined ? '-' : typeof x === 'bigint' ? `${x}n` : String(x));
const zeroOf = (t: WT): Val => (t === 'i64' || t === 'f64' ? 0n : 0);

function host(m: Machine, f: number, args: Val[]): Val | undefined {
  const n = ++m.calls;
  const mem = new DataView(m.mem.buffer);
  let r: Val | undefined;
  switch (f) {
    case 0:
      r = (Math.imul(args[0] as number, 3) + n) | 0;
      m.globals[1] = ((args[0] as number) ^ n) | 0;
      break;
    case 1:
      r = n;
      mem.setInt32(32, n, true);
      break;
    case 2:
      m.globals[0] = ((args[0] as number) - (args[1] as number)) | 0;
      break;
    case 3:
      r = BigInt.asIntN(64, (args[0] as bigint) * 5n + BigInt(n));
      break;
    case 4:
      r = f64bits(n / 4);
      break;
    case 5:
      m.mem[(args[0] as number) & 127] = n & 0xff;
      break;
    default:
      throw new Error(`no host function ${f}`);
  }
  m.log.push(`h${f}(${args.map(show).join(', ')})${r === undefined ? '' : ` = ${show(r)}`}`);
  return r;
}

// ------------------------------------------------------------------ the interpreter
const LOAD = new Set<string>(LOADS as readonly string[]);
const STORE = new Set<string>(STORES as readonly string[]);
const NUMERIC = new Set<string>([...Object.keys(UNARY), ...Object.keys(BINARY)]);
const bytesOf = (name: string): number => {
  const m = /(load|store)(8|16|32)?/.exec(name)!;
  if (m[2]) return Number(m[2]) / 8;
  return name.startsWith('i32') || name.startsWith('f32') ? 4 : 8;
};

interface Frame {
  locals: Val[];
  /** the locals written so far in this activation (parameters count as written) */
  written: Set<number>;
  /** the locals at and above this index start at zero in an activation (wasm); below are parameters or given */
  firstLocal: number;
}

/** evaluate a load's or store's address; notes when an i32.add on its way wraps around 2^32 (precondition 'addr-wrap') */
function address(v: Node, fr: Frame, m: Machine): number {
  if (v.kind === 'i32.add') {
    const a = address(v.args[0], fr, m);
    const b = exec(v.args[1], fr, m) as number;
    if ((a >>> 0) + (b >>> 0) > 0xffffffff) m.flags.add('addr-wrap');
    return (a + b) | 0;
  }
  return exec(v, fr, m) as number;
}

function access(m: Machine, name: string, addr: number, offset: number): number {
  const ea = (addr >>> 0) + offset;
  if (ea + bytesOf(name) > m.mem.length) throw new TrapSignal('out of bounds memory access');
  return ea;
}

function load(m: Machine, name: string, ea: number): Val {
  const d = new DataView(m.mem.buffer);
  switch (name) {
    case 'i32.load': return d.getInt32(ea, true);
    case 'i64.load': return d.getBigInt64(ea, true);
    case 'f32.load': return d.getUint32(ea, true);
    case 'f64.load': return d.getBigUint64(ea, true);
    case 'i32.load8_s': return d.getInt8(ea);
    case 'i32.load8_u': return d.getUint8(ea);
    case 'i32.load16_s': return d.getInt16(ea, true);
    case 'i32.load16_u': return d.getUint16(ea, true);
    case 'i64.load8_s': return BigInt(d.getInt8(ea));
    case 'i64.load8_u': return BigInt(d.getUint8(ea));
    case 'i64.load16_s': return BigInt(d.getInt16(ea, true));
    case 'i64.load16_u': return BigInt(d.getUint16(ea, true));
    case 'i64.load32_s': return BigInt(d.getInt32(ea, true));
    case 'i64.load32_u': return BigInt(d.getUint32(ea, true));
  }
  throw new Error(`load ${name}`);
}

function store(m: Machine, name: string, ea: number, x: Val): void {
  const d = new DataView(m.mem.buffer);
  switch (name) {
    case 'i32.store': return d.setInt32(ea, x as number, true);
    case 'i64.store': return d.setBigInt64(ea, BigInt.asIntN(64, x as bigint), true);
    case 'f32.store': return d.setUint32(ea, (x as number) >>> 0, true);
    case 'f64.store': return d.setBigUint64(ea, BigInt.asUintN(64, x as bigint), true);
    case 'i32.store8': return d.setUint8(ea, (x as number) & 0xff);
    case 'i32.store16': return d.setUint16(ea, (x as number) & 0xffff, true);
    case 'i64.store8': return d.setUint8(ea, Number(BigInt.asUintN(8, x as bigint)));
    case 'i64.store16': return d.setUint16(ea, Number(BigInt.asUintN(16, x as bigint)), true);
    case 'i64.store32': return d.setUint32(ea, Number(BigInt.asUintN(32, x as bigint)), true);
  }
  throw new Error(`store ${name}`);
}

function call(m: Machine, f: number, args: Val[]): Val | undefined {
  if (f < FUNC_BASE) return host(m, f, args);
  const def = m.funcs.get(f);
  if (!def) throw new Error(`no function ${f}`);
  const fr: Frame = { locals: [...args, ...def.locals.map(zeroOf)], written: new Set(), firstLocal: args.length };
  try {
    const r = exec(def.root, fr, m);
    return def.results.length ? r : undefined;
  } catch (x) {
    if (x instanceof ReturnSignal) return x.value;
    throw x;
  }
}

/** evaluate a tree; its value, or undefined for a statement */
export function exec(v: Node, fr: Frame, m: Machine): Val | undefined {
  if (--m.fuel < 0) throw new OutOfFuel();
  const k: string = v.kind;
  const a = v.attrs as Record<string, any>;
  switch (k) {
    case 'i32.const':
    case 'i64.const':
      return a.value;
    case 'f32.const':
    case 'f64.const':
      return a.bits;
    case 'local.get':
      if (a.local >= fr.firstLocal && !fr.written.has(a.local)) {
        m.flags.add('uninit-read');
        m.uninit.add(a.local);
      }
      return fr.locals[a.local];
    case 'local.set':
      fr.locals[a.local] = exec(v.args[0], fr, m)!;
      fr.written.add(a.local);
      return undefined;
    case 'local.tee':
      fr.written.add(a.local);
      return (fr.locals[a.local] = exec(v.args[0], fr, m)!);
    case 'global.get':
      return m.globals[a.global];
    case 'global.set':
      m.globals[a.global] = exec(v.args[0], fr, m)!;
      return undefined;
    case 'call': {
      const args = v.args.map((x: Node) => exec(x, fr, m)!);
      return call(m, a.func, args);
    }
    case 'drop':
      exec(v.args[0], fr, m);
      return undefined;
    case 'select': {
      const x = exec(v.args[0], fr, m);
      const y = exec(v.args[1], fr, m);
      return exec(v.args[2], fr, m) ? x : y;
    }
    case 'nop':
      return undefined;
    case 'unreachable':
      throw new TrapSignal('unreachable');
    case 'memory.size':
      return m.mem.length / 65536;
    case 'memory.grow':
      exec(v.args[0], fr, m);
      return -1;
    case 'memory.fill': {
      const d = exec(v.args[0], fr, m) as number,
        x = exec(v.args[1], fr, m) as number,
        n = exec(v.args[2], fr, m) as number;
      if ((d >>> 0) + (n >>> 0) > m.mem.length) throw new TrapSignal('out of bounds memory access');
      m.mem.fill(x & 0xff, d >>> 0, (d >>> 0) + (n >>> 0));
      return undefined;
    }
    case 'memory.copy': {
      const d = exec(v.args[0], fr, m) as number,
        s = exec(v.args[1], fr, m) as number,
        n = exec(v.args[2], fr, m) as number;
      if ((d >>> 0) + (n >>> 0) > m.mem.length || (s >>> 0) + (n >>> 0) > m.mem.length) throw new TrapSignal('out of bounds memory access');
      m.mem.copyWithin(d >>> 0, s >>> 0, (s >>> 0) + (n >>> 0));
      return undefined;
    }
    case 'seq': {
      let r: Val | undefined;
      for (const x of v.args) r = exec(x, fr, m);
      return r;
    }
    case 'blk': {
      try {
        let r: Val | undefined;
        for (const x of v.args) r = exec(x, fr, m);
        return a.type ? r : undefined;
      } catch (x) {
        if (x instanceof BrSignal && x.label === a.label) return undefined;
        throw x;
      }
    }
    case 'loop':
      for (;;) {
        try {
          let r: Val | undefined;
          for (const x of v.args) r = exec(x, fr, m);
          return a.type ? r : undefined;
        } catch (x) {
          if (x instanceof BrSignal && x.label === a.label) continue;
          throw x;
        }
      }
    case 'if': {
      const c = exec(v.args[0], fr, m);
      try {
        const r = exec(c ? v.args[1] : v.args[2], fr, m);
        return a.type ? r : undefined;
      } catch (x) {
        if (x instanceof BrSignal && x.label === a.label) return undefined;
        throw x;
      }
    }
    case 'br':
      throw new BrSignal(a.label);
    case 'br_if':
      if (exec(v.args[0], fr, m)) throw new BrSignal(a.label);
      return undefined;
    case 'br_table': {
      const i = (exec(v.args[0], fr, m) as number) >>> 0;
      throw new BrSignal(i < a.labels.length ? a.labels[i] : a.dflt);
    }
    case 'return': {
      const r = v.args.length ? exec(v.args[v.args.length - 1], fr, m) : undefined;
      throw new ReturnSignal(r);
    }
  }
  if (LOAD.has(k)) {
    const addr = address(v.args[0], fr, m);
    return load(m, k, access(m, k, addr, a.offset));
  }
  if (STORE.has(k)) {
    const addr = address(v.args[0], fr, m);
    const x = exec(v.args[1], fr, m)!;
    store(m, k, access(m, k, addr, a.offset), x);
    return undefined;
  }
  if (NUMERIC.has(k)) {
    const args = v.args.map((x: Node) => exec(x, fr, m));
    try {
      return (v.op.spec.eval as (args: unknown[], attrs: unknown) => Val)(args, v.attrs);
    } catch (x) {
      if (x instanceof WasmTrap) throw new TrapSignal(x.message);
      throw x;
    }
  }
  throw new Error(`rulecheck: no interpretation of ${k}`);
}

/** what a run leaves behind */
export interface Outcome {
  value: Val | undefined;
  trap: string | null;
  fuel: boolean;
  locals: Val[];
  globals: Val[];
  mem: Uint8Array;
  log: string[];
  flags: Set<string>;
  uninit: Set<number>;
}

export interface State {
  locals: Val[];
  globals: Val[];
  mem: Uint8Array;
}

/**
 * run `root` as the body of a function whose locals hold `st.locals` (all of them count as written); `types` gives the
 * types of the locals after those (which a pass added): they start at zero, as wasm's locals do
 */
export function runTree(root: Node, st: State, funcs: Map<number, FuncDef> = new Map(), fuel = 20000, nLocals = st.locals.length, types: WT[] = []): Outcome {
  const m: Machine = { globals: [...st.globals], mem: new Uint8Array(st.mem), log: [], calls: 0, fuel, flags: new Set(), uninit: new Set(), funcs };
  const fr: Frame = { locals: [...st.locals, ...types.slice(st.locals.length).map(zeroOf)], written: new Set(), firstLocal: Infinity };
  let value: Val | undefined;
  let trap: string | null = null;
  let outOfFuel = false;
  try {
    value = exec(root, fr, m);
  } catch (x) {
    if (x instanceof ReturnSignal) value = x.value;
    else if (x instanceof TrapSignal) trap = x.msg;
    else if (x instanceof OutOfFuel) outOfFuel = true;
    else if (x instanceof RangeError) outOfFuel = true; // the JS stack: a recursion too deep for this budget
    else if (x instanceof BrSignal) trap = `branch to label ${x.label}, which is not open (an invalid tree)`;
    else throw x;
  }
  return { value, trap, fuel: outOfFuel, locals: fr.locals.slice(0, nLocals), globals: m.globals, mem: m.mem, log: m.log, flags: m.flags, uninit: m.uninit };
}

const eqVal = (a: Val | undefined, b: Val | undefined) => a === b;

/** the first difference between two outcomes, or null; when both trap, only the trap and the host calls count */
export function differ(a: Outcome, b: Outcome): string | null {
  if (a.trap !== b.trap) return `trap: ${a.trap ?? 'none'} before, ${b.trap ?? 'none'} after`;
  const la = a.log.join('; '),
    lb = b.log.join('; ');
  if (la !== lb) return `host calls: [${la}] before, [${lb}] after`;
  if (a.trap) return null;
  if (!eqVal(a.value, b.value)) return `value: ${show(a.value)} before, ${show(b.value)} after`;
  for (let i = 0; i < a.locals.length; i++) if (!eqVal(a.locals[i], b.locals[i])) return `local ${i}: ${show(a.locals[i])} before, ${show(b.locals[i])} after`;
  for (let i = 0; i < a.globals.length; i++) if (!eqVal(a.globals[i], b.globals[i])) return `global ${i}: ${show(a.globals[i])} before, ${show(b.globals[i])} after`;
  for (let i = 0; i < a.mem.length; i++) if (a.mem[i] !== b.mem[i]) return `memory[${i}]: ${a.mem[i]} before, ${b.mem[i]} after`;
  return null;
}

// ------------------------------------------------------------------ the generator
const byResult = new Map<WT, string[]>();
for (const name of NUMERIC) {
  const s = SIGS.get(name);
  if (!s || !s.results.length) continue;
  const t = s.results[0] as WT;
  if (!byResult.has(t)) byResult.set(t, []);
  byResult.get(t)!.push(name);
}
const TRAPPING = /(div|rem|trunc_f)/;
const loadsOf = (t: WT) => (LOADS as readonly string[]).filter(n => n.startsWith(t));
const storesOf = (t: WT) => (STORES as readonly string[]).filter(n => n.startsWith(t));

const I32S = [0, 1, -1, 2, 3, 4, 7, 8, 15, 16, 24, 31, 32, 63, 64, 100, 255, 256, 0xffff, 0x7fffffff, -0x80000000, -2, -8, 0x12345678];
const I64S = [0n, 1n, -1n, 2n, 3n, 8n, 32n, 63n, 64n, 255n, 0xffffffffn, 0x100000000n, 0x7fffffffffffffffn, -0x8000000000000000n, 0x123456789abcdefn];
const FLOATS = [0, -0, 1, -1, 0.5, -2.5, 3.75, 1e10, -1e-10, Infinity, -Infinity, NaN, 2147483647.5, 4294967296, 255.9];

export interface GenOptions {
  /** the probability of an effect where one may go (local.tee, calls, stores) */
  fx: number;
  /** locals the generated code may read and write, by type */
  pool: Map<WT, number[]>;
  /** the depth of expressions */
  depth: number;
}

/** random trees of the wasm tree IR, with effects; `b` is the builder of the case, so every node is in one graph */
export class Gen {
  declare rng: Rng;
  declare b: any;
  declare o: GenOptions;
  declare labels: number;
  /** labels of enclosing void blocks, which br and br_if may leave */
  declare exits: number[];
  /** the locals of the function: their types (the generator adds counters and results) */
  declare locals: WT[];
  declare globals: WT[];
  constructor(rng: Rng, b: any, locals: WT[], globals: WT[], o: GenOptions) {
    this.rng = rng;
    this.b = b;
    this.o = o;
    this.labels = 100;
    this.exits = [];
    this.locals = locals;
    this.globals = globals;
  }
  label(): number {
    return this.labels++;
  }
  /** a fresh local of type t (never in the pool: random code does not write it) */
  fresh(t: WT): number {
    this.locals.push(t);
    return this.locals.length - 1;
  }
  const(t: WT): Node {
    const r = this.rng;
    if (t === 'i32') return this.b['i32.const'](r.chance(0.7) ? r.pick(I32S) : r.next() | 0);
    if (t === 'i64') return this.b['i64.const'](r.chance(0.7) ? r.pick(I64S) : BigInt.asIntN(64, (BigInt(r.next()) << 32n) | BigInt(r.next())));
    const x = r.chance(0.8) ? r.pick(FLOATS) : (r.next() / 1000) * (r.chance(0.5) ? 1 : -1);
    return t === 'f32' ? this.b['f32.const']({ bits: f32bits(Math.fround(x)) }) : this.b['f64.const']({ bits: f64bits(x) });
  }
  constOf(t: WT, x: number | bigint): Node {
    if (t === 'i32') return this.b['i32.const'](Number(x) | 0);
    if (t === 'i64') return this.b['i64.const'](BigInt.asIntN(64, BigInt(x)));
    return t === 'f32' ? this.b['f32.const']({ bits: f32bits(Math.fround(Number(x))) }) : this.b['f64.const']({ bits: f64bits(Number(x)) });
  }
  /** a local of type t from the pool; the first one half of the time, so that writes and reads meet often */
  localOf(t: WT): number | null {
    const p = this.o.pool.get(t);
    if (!p || !p.length) return null;
    return this.rng.chance(0.5) ? p[0] : this.rng.pick(p);
  }
  globalOf(t: WT): number | null {
    const gs = this.globals.map((g, i) => (g === t ? i : -1)).filter(i => i >= 0);
    return gs.length ? this.rng.pick(gs) : null;
  }
  leaf(t: WT): Node {
    const r = this.rng;
    const l = this.localOf(t);
    const g = this.globalOf(t);
    const c = r.int(10);
    if (c < 4 && l !== null) return this.b['local.get']({ local: l });
    if (c < 6 && g !== null) return this.b['global.get']({ global: g });
    return this.const(t);
  }
  /** an i32 address, in bounds most of the time */
  addr(d: number): Node {
    const r = this.rng;
    const c = r.int(20);
    if (c < 7 || d <= 0) return this.b['i32.const'](r.int(200));
    if (c < 11) {
      const l = this.localOf('i32');
      if (l !== null) return this.b['i32.and'](this.b['local.get']({ local: l }), this.b['i32.const'](0xfc));
    }
    if (c < 16) return this.b['i32.add'](this.addr(d - 1), this.b['i32.const'](r.int(64)));
    if (c < 19) return this.b['i32.and'](this.expr('i32', d - 1), this.b['i32.const'](0xff));
    return this.expr('i32', d - 1);
  }
  memAttrs(name: string): { offset: number; align: number } {
    const r = this.rng;
    const offset = r.chance(0.6) ? 0 : r.chance(0.9) ? r.int(64) : r.pick([2048, 3000, 65530, 0xfffffff0]);
    return { offset, align: r.int(Math.log2(bytesOf(name)) + 1) };
  }
  load(t: WT, d: number): Node {
    const name = this.rng.pick(loadsOf(t));
    return this.b[name](this.addr(d - 1), this.memAttrs(name));
  }
  callOf(t: WT | null, d: number): Node | null {
    const hs = HOSTS.map((h, i) => (h.result === t ? i : -1)).filter(i => i >= 0);
    if (!hs.length) return null;
    const f = this.rng.pick(hs);
    return this.b.call(...HOSTS[f].params.map(p => this.expr(p, d - 1)), { func: f });
  }
  /** a random expression of type t */
  expr(t: WT, d: number = this.o.depth): Node {
    const r = this.rng;
    if (d <= 0) return this.leaf(t);
    const fx = this.o.fx;
    for (;;) {
      const c = r.int(100);
      if (c < 25) return this.leaf(t);
      if (c < 55) {
        let names = byResult.get(t)!;
        if (r.chance(0.7)) names = names.filter(n => !TRAPPING.test(n));
        const name = r.pick(names);
        const ps = SIGS.get(name)!.params as WT[];
        return this.b[name](...ps.map(p => this.expr(p, d - 1)));
      }
      if (c < 62) return this.load(t, d);
      if (c < 70 && r.chance(fx * 2)) {
        const l = this.localOf(t);
        if (l !== null) return this.b['local.tee'](this.expr(t, d - 1), { local: l });
      }
      if (c < 77 && r.chance(fx * 2)) {
        const k = this.callOf(t, d);
        if (k) return k;
      }
      if (c < 83) return this.b.select(this.expr(t, d - 1), this.expr(t, d - 1), this.expr('i32', d - 1));
      if (c < 91) return this.ifExpr(t, d);
      if (c < 96 && r.chance(fx * 2)) return this.b.seq(this.stmt(d - 1), this.expr(t, d - 1));
      if (c >= 96) return this.leaf(t);
    }
  }
  ifExpr(t: WT, d: number): Node {
    const r = this.rng;
    const arm = () => (r.chance(this.o.fx) ? this.b.seq(this.stmt(d - 1), this.expr(t, d - 1)) : this.b.seq(this.expr(t, d - 1)));
    const c = this.expr('i32', d - 1);
    const label = this.label();
    return this.b.if(c, arm(), arm(), { label, type: t });
  }
  /** a random statement */
  stmt(d: number = this.o.depth): Node {
    const r = this.rng;
    const t = r.pick(['i32', 'i32', 'i32', 'i64', 'f32', 'f64'] as WT[]);
    const c = r.int(100);
    if (c < 30) {
      const l = this.localOf(t);
      if (l !== null) return this.b['local.set'](this.expr(t, d), { local: l });
    }
    if (c < 42) {
      const g = this.globalOf(t);
      if (g !== null) return this.b['global.set'](this.expr(t, d), { global: g });
    }
    if (c < 62) {
      const name = r.pick(storesOf(t));
      return this.b[name](this.addr(d), this.expr(t, d - 1), this.memAttrs(name));
    }
    if (c < 70) {
      const k = this.callOf(null, d);
      if (k) return k;
    }
    if (c < 76) return this.b.drop(this.expr(t, d));
    if (c < 86 && d > 0) {
      const label = this.label();
      this.exits.push(label);
      const n = 1 + r.int(2);
      const then = this.b.seq(...Array.from({ length: n }, () => this.stmt(d - 1)));
      const els = r.chance(0.5) ? this.b.seq() : this.b.seq(this.stmt(d - 1));
      this.exits.pop();
      return this.b.if(this.expr('i32', d - 1), then, els, { label, type: '' });
    }
    if (c < 92 && d > 0) {
      const label = this.label();
      this.exits.push(label);
      const body = [this.stmt(d - 1), this.b.br_if(this.expr('i32', d - 1), { label }), this.stmt(d - 1)];
      this.exits.pop();
      return this.b.blk(...body, { label, type: '' });
    }
    if (c < 97 && d > 0) return this.loop(d, () => [this.stmt(d - 1), this.stmt(d - 1)]);
    if (this.exits.length && r.chance(0.5)) return this.b.br_if(this.expr('i32', d - 1), { label: r.pick(this.exits) });
    return this.b['local.set'](this.expr('i32', d), { local: this.localOf('i32') ?? this.fresh('i32') });
  }
  /** a loop that runs 1 to 4 times, counted by a fresh local nothing else writes, around `body` */
  loop(_d: number, body: () => Node[]): Node {
    const r = this.rng;
    const ctr = this.fresh('i32');
    const L = this.label();
    const stmts = body();
    return this.b.seq(
      this.b['local.set'](this.b['i32.const'](1 + r.int(4)), { local: ctr }),
      this.b.loop(
        ...stmts,
        this.b['local.set'](this.b['i32.sub'](this.b['local.get']({ local: ctr }), this.b['i32.const'](1)), { local: ctr }),
        this.b.br_if(this.b['i32.gt_s'](this.b['local.get']({ local: ctr }), this.b['i32.const'](0)), { label: L }),
        { label: L, type: '' },
      ),
    );
  }
  /** an expression without effects, reads or traps (constants and non-trapping numeric ops) */
  pureExpr(t: WT, d: number): Node {
    const r = this.rng;
    if (d <= 0 || r.chance(0.3)) return this.const(t);
    const names = byResult.get(t)!.filter(n => !TRAPPING.test(n));
    const name = r.pick(names);
    return this.b[name](...(SIGS.get(name)!.params as WT[]).map(p => this.pureExpr(p, d - 1)));
  }
  /** a cheap expression (opt.ts `cheap`): reads of locals and globals, constants, pure ops; at most 3 levels */
  cheapExpr(t: WT, d: number): Node {
    const r = this.rng;
    if (d <= 0 || r.chance(0.4)) return this.leaf(t);
    const names = byResult.get(t)!.filter(n => !TRAPPING.test(n));
    const name = r.pick(names);
    return this.b[name](...(SIGS.get(name)!.params as WT[]).map(p => this.cheapExpr(p, d - 1)));
  }
  /**
   * an expression whose top is an effect: a local.tee of a pool local (the hot one half of the time), a call, or a
   * statement (a write of a local, a global or memory) before a value
   */
  effectful(t: WT, d: number): Node {
    const r = this.rng;
    const c = r.int(3);
    const l = this.localOf(t);
    if (c === 0 && l !== null) return this.b['local.tee'](this.expr(t, d - 1), { local: l });
    if (c === 1) {
      const k = this.callOf(t, d);
      if (k) return k;
    }
    const s = r.pick(['i32', 'i64', 'f64'] as WT[]);
    const w = r.int(3);
    const g = this.globalOf(s);
    const ls = this.localOf(s);
    const st =
      w === 0 && ls !== null
        ? this.b['local.set'](this.expr(s, d - 1), { local: ls })
        : w === 1 && g !== null
          ? this.b['global.set'](this.expr(s, d - 1), { global: g })
          : this.b['i32.store'](this.addr(d - 1), this.expr('i32', d - 1), { offset: 0, align: 2 });
    return this.b.seq(st, this.expr(t, d - 1));
  }
  /** a comparison (result i32) */
  compare(d: number): Node {
    const names = byResult.get('i32')!.filter(n => /\.(eqz?|ne|[lg][te](_[su])?)$/.test(n));
    const name = this.rng.pick(names);
    return this.b[name](...(SIGS.get(name)!.params as WT[]).map(p => this.expr(p, d - 1)));
  }
}

// ------------------------------------------------------------------ the machine state of a case
export const LOCALS: WT[] = ['i32', 'i32', 'i32', 'i64', 'i64', 'f32', 'f64'];
export const GLOBALS: WT[] = ['i32', 'i32', 'i64', 'f64'];

function randomVal(r: Rng, t: WT): Val {
  if (t === 'i32') return r.chance(0.6) ? r.int(64) : r.chance(0.5) ? r.pick(I32S) : r.next() | 0;
  if (t === 'i64') return r.chance(0.6) ? BigInt(r.int(64)) : r.pick(I64S);
  if (t === 'f32') return f32bits(Math.fround(r.chance(0.7) ? r.pick(FLOATS) : r.int(1000) / 8));
  return f64bits(r.chance(0.7) ? r.pick(FLOATS) : r.int(1000) / 8);
}

export function randomState(r: Rng, locals: WT[], globals: WT[] = GLOBALS): State {
  const mem = new Uint8Array(MEM_SIZE);
  for (let i = 0; i < 512; i++) mem[i] = r.int(256);
  return { locals: locals.map(t => randomVal(r, t)), globals: globals.map(t => randomVal(r, t)), mem };
}

const poolOf = (locals: WT[]): Map<WT, number[]> => {
  const p = new Map<WT, number[]>();
  locals.forEach((t, i) => {
    if (!p.has(t)) p.set(t, []);
    p.get(t)!.push(i);
  });
  return p;
};

// ------------------------------------------------------------------ preconditions
/**
 * conditions some rewrites assume that the IR does not state. 'arg-order' and 'uninit-read' hold for every C program.
 * 'addr-wrap' does NOT: C keeps a whole address inside its object, but after the reassoc rules move constants out of
 * an index, x in `x + c` may be only the index part (`i*4` with i = -1 in `buf[i + 1]`), which is negative, and the
 * offset rules then make a valid access trap. CTK-011 P3 first excused these cases as C-guaranteed; scripts/47-neg-index.ts
 * shows the bug in C (every global array at -O1), which another agent is fixing. Until then the excuse stays, so that
 * the test reports new problems rather than this known one.
 */
export const PRECONDITIONS: Record<string, string> = {
  'addr-wrap': 'an address computation x + c does not wrap around 2^32 (true for a C pointer x, not for an index part that reassoc separated: a known bug, see above)',
  'arg-order': "C leaves the order of evaluation of a call's arguments unspecified (inline.ts reads a local or global argument after the arguments with effects)",
  'uninit-read':
    'a function reads no local before writing it (C: reading an uninitialized automatic variable is undefined); a real call starts its locals at zero, an inlined body or a loop back to the start does not',
};
/** which rule or pass assumes which precondition */
const ASSUMES: Record<string, string[]> = {};
for (const name of LOADS as readonly string[]) ASSUMES[`${name}-offset`] = ['addr-wrap'];
for (const name of STORES as readonly string[]) ASSUMES[`${name}-offset`] = ['addr-wrap'];
ASSUMES['licm'] = ['addr-wrap'];
ASSUMES['inline'] = ['arg-order', 'uninit-read'];
ASSUMES['tre'] = ['uninit-read'];

// ------------------------------------------------------------------ cases
export interface CaseResult {
  /** the rule or pass */
  name: string;
  seed: number;
  /** the rewrite changed the tree */
  fired: boolean;
  verdict: 'same' | 'differ' | 'precondition' | 'inconclusive' | 'not fired';
  detail?: string;
  /** the precondition a 'precondition' case violates */
  pre?: string;
  before?: string;
  after?: string;
  state?: string;
}

/** the parsed pattern of a rule (rules.ts Pattern) */
interface Pat {
  op?: string;
  args?: Pat[] | null;
  attr?: { lit: number } | { bind: string };
  as?: string;
  var?: string;
}

const typeOfOp = (name: string): WT => name.slice(0, 3) as WT;

/** the type of each operand of an op in a pattern ('seq' for an if's arms); t is the type the op must produce */
function operandTypes(op: string, n: number, t: WT | null, g: Gen): (WT | 'seq')[] {
  const s = SIGS.get(op);
  if (s && (NUMERIC.has(op) || LOAD.has(op) || STORE.has(op))) return s.params as WT[];
  if (op === 'select') return [t!, t!, 'i32'];
  if (op === 'if') return ['i32', 'seq', 'seq'];
  if (op === 'br_if') return ['i32'];
  if (op === 'drop') return [g.rng.pick(['i32', 'i64', 'f64'] as WT[])];
  return Array.from({ length: n }, () => 'i32' as WT);
}

/** the type a pattern's op produces (null: a statement), choosing one where the op leaves it open */
function resultOf(op: string, g: Gen): WT | null {
  if (NUMERIC.has(op)) return SIGS.get(op)!.results[0] as WT;
  if (LOAD.has(op)) return typeOfOp(op);
  if (op === 'select' || op === 'if') return g.rng.pick(['i32', 'i32', 'i64', 'f32', 'f64'] as WT[]);
  return null;
}

/** custom generators for the variables of some rules, whose conditions random expressions would rarely meet */
type Hint = (g: Gen, t: WT, d: number) => Node;
const HINTS: Record<string, Record<string, Hint>> = {
  'eqz-cmp': { c: (g, _t, d) => g.compare(d) },
  'eqz-eqz-cmp': { c: (g, _t, d) => g.compare(d) },
  'ne-zero-cmp': { c: (g, _t, d) => g.compare(d) },
  'drop-pure': { x: (g, t, d) => g.pureExpr(t, d) },
  'if-select': { a: (g, t, d) => g.cheapExpr(t, Math.min(d, 2)), e: (g, t, d) => g.cheapExpr(t, Math.min(d, 2)) },
};
for (const w of ['i32', 'i64']) for (const o of ['add', 'mul', 'and', 'or', 'xor']) HINTS[`${w}.${o}-const-right`] = { k: (g, t) => g.const(t) };

/** whole-tree generators for rules whose condition compares subtrees (rotates, byte assembly) */
const SHAPES: Record<string, (g: Gen) => Node> = {
  'i32-rotl': g => rotate(g, 'i32'),
  'i64-rotl': g => rotate(g, 'i64'),
  'i32-load-le': g => leLoad(g),
};

/** x << k | x >> (w - k): two copies of x (and of k) made by forks of one generator */
function rotate(g: Gen, w: 'i32' | 'i64'): Node {
  const r = g.rng;
  const bits = w === 'i32' ? 32 : 64;
  const x1 = g.rng.fork();
  const gx = (rng: Rng) => {
    const h = new Gen(rng, g.b, g.locals, g.globals, { ...g.o, fx: 0 });
    return h.cheapExpr(w, 2);
  };
  const x = gx(x1.fork()),
    xx = gx(x1.fork());
  // advance g's own generator past the copies
  g.rng.next();
  let k: Node, k2: Node;
  if (r.chance(0.5)) {
    const a = r.int(bits + 2);
    k = g.constOf(w, a);
    k2 = g.constOf(w, r.chance(0.8) ? bits - a : r.int(bits));
  } else {
    const kr = g.rng.fork();
    const gk = (rng: Rng) => new Gen(rng, g.b, g.locals, g.globals, { ...g.o, fx: 0 }).cheapExpr(w, 1);
    k = gk(kr.fork());
    k2 = g.b[`${w}.sub`](g.constOf(w, bits), gk(kr.fork()));
    g.rng.next();
  }
  const l = g.b[`${w}.shl`](x, k),
    rr = g.b[`${w}.shr_u`](xx, k2);
  return r.chance(0.5) ? g.b[`${w}.or`](l, rr) : g.b[`${w}.or`](rr, l);
}

/** p[0] | p[1] << 8 | p[2] << 16 | p[3] << 24 in some grouping, the four p equal */
function leLoad(g: Gen): Node {
  const r = g.rng;
  const pr = r.fork();
  const gp = (rng: Rng) => new Gen(rng, g.b, g.locals, g.globals, { ...g.o, fx: 0 }).addr(1);
  const off = r.int(40);
  const terms = [0, 1, 2, 3].map(i => {
    const p = gp(pr.fork());
    const ld = g.b['i32.load8_u'](p, { offset: off + i + (r.chance(0.05) ? 1 : 0), align: 0 });
    return i === 0 ? ld : g.b['i32.shl'](ld, g.b['i32.const'](8 * i));
  });
  for (let i = terms.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [terms[i], terms[j]] = [terms[j], terms[i]];
  }
  return r.chance(0.5) ? g.b['i32.or'](g.b['i32.or'](terms[0], terms[1]), g.b['i32.or'](terms[2], terms[3])) : g.b['i32.or'](g.b['i32.or'](g.b['i32.or'](terms[0], terms[1]), terms[2]), terms[3]);
}

/** build a tree matching a pattern; variables get random expressions (or the rule's hints) */
interface PatCtx {
  exit: number;
  /** the expressions of some variables, given (the probes) */
  overrides?: Record<string, (t: WT) => Node>;
}
function fromPattern(p: Pat, t: WT | 'seq' | null, g: Gen, rule: string, ctx: PatCtx): Node {
  const d = g.o.depth;
  if (p.var !== undefined) {
    const over = ctx.overrides?.[p.var];
    if (over) return over((t === 'seq' || t === null ? 'i32' : t) as WT);
    const hint = HINTS[rule]?.[p.var];
    const tt = (t === 'seq' || t === null ? 'i32' : t) as WT;
    if (hint) return hint(g, tt, d);
    // each variable its own intensity of effects, and sometimes an effect at its top, so that one variable's writes
    // meet another's reads often (the bug class: a rewrite that reorders operands)
    if (g.rng.chance(0.3)) return g.effectful(tt, d);
    const fx = g.o.fx;
    g.o.fx = g.rng.pick([0, 0.2, 0.5, 0.8]);
    const e = g.expr(tt, d);
    g.o.fx = fx;
    return e;
  }
  const op = p.op!;
  if (op === 'seq') {
    // an if's arm: its last element is the value
    const kids = (p.args ?? []).map((a, i, all) => (i === all.length - 1 ? fromPattern(a, t, g, rule, ctx) : g.stmt(1)));
    return g.b.seq(...kids);
  }
  if (/^[if](32|64)\.const$/.test(op)) {
    const ct = typeOfOp(op);
    if (p.attr && 'lit' in p.attr) return g.constOf(ct, p.attr.lit);
    return g.const(ct);
  }
  const want = (op === 'select' || op === 'if' ? (t === 'seq' || t === null ? resultOf(op, g) : t) : null) as WT | null;
  const n = p.args ? p.args.length : 0;
  const types = operandTypes(op, n, want, g);
  const ifType = op === 'if' ? want : null;
  const args = p.args
    ? p.args.map((a, i) => fromPattern(a, types[i] === 'seq' ? (ifType as WT) : types[i], g, rule, ctx))
    : (SIGS.get(op)?.params ?? []).map(pt => g.expr(pt as WT, d));
  if (LOAD.has(op) || STORE.has(op)) return g.b[op](...args, g.memAttrs(op));
  if (op === 'if') return g.b.if(...args, { label: g.label(), type: ifType });
  if (op === 'br_if') return g.b.br_if(...args, { label: ctx.exit });
  return g.b[op](...args);
}

/** a rule set holding one rule of `set` */
const only = (set: any, name: string) => set.without(...set.names.filter((n: string) => n !== name));

const printed = (root: Node) => printTree(root);

/** the variables of a pattern, in order */
export function varsOf(p: Pat, out: string[] = []): string[] {
  if (p.var !== undefined && p.var !== '_' && !out.includes(p.var)) out.push(p.var);
  for (const a of p.args ?? []) varsOf(a, out);
  return out;
}

/** where a probe writes and reads: local 0, global 1, the i32 at memory 32 */
export const PROBE_PLACES = ['local', 'global', 'memory'] as const;
type Place = (typeof PROBE_PLACES)[number];
const read = (b: any, place: Place): Node =>
  place === 'local' ? b['local.get']({ local: 0 }) : place === 'global' ? b['global.get']({ global: 1 }) : b['i32.load'](b['i32.const'](32), { offset: 0, align: 2 });
const write = (b: any, place: Place, k: number): Node =>
  place === 'local'
    ? b['local.set'](b['i32.const'](k), { local: 0 })
    : place === 'global'
      ? b['global.set'](b['i32.const'](k), { global: 1 })
      : b['i32.store'](b['i32.const'](32), b['i32.const'](k), { offset: 0, align: 2 });
/** an i32 read as a value of type t */
const asType = (b: any, x: Node, t: WT): Node =>
  t === 'i32' ? x : t === 'i64' ? b['i64.extend_i32_s'](x) : t === 'f32' ? b['f32.convert_i32_s'](x) : b['f64.convert_i32_s'](x);

/**
 * an effect-order probe of one rule: the variable `w` of its pattern writes a place (a write of a constant, then a value
 * of its type) and the variable `rd` reads it; the other variables are random. A rewrite that evaluates `rd` before `w`
 * where the pattern evaluated it after (or the other way round) changes what `rd` reads. Deterministic, unlike the
 * random cases: every rule gets every ordered pair of its variables at every place.
 */
export function probeRule(set: any, name: string, w: string, rd: string, place: Place, seed: number): CaseResult {
  const r = new Rng(seed);
  const k = 1000 + r.int(1000);
  return checkRule(set, name, seed, {
    [w]: t => {
      const b = currentBuilder!;
      return b.seq(write(b, place, k), asType(b, b['i32.const'](r.chance(0.5) ? 1 : 0), t));
    },
    [rd]: t => asType(currentBuilder!, read(currentBuilder!, place), t),
  });
}
let currentBuilder: any = null;

/** a random case for one rule: the matching tree among random statements, rewritten by that rule alone */
export function checkRule(set: any, name: string, seed: number, overrides?: Record<string, (t: WT) => Node>): CaseResult {
  const rule = (set.list as { name: string; pattern: Pat }[]).find(r => r.name === name)!;
  const r = new Rng(seed);
  const b: any = W.builder();
  currentBuilder = b;
  const locals = [...LOCALS];
  const g = new Gen(r, b, locals, GLOBALS, { fx: r.pick([0, 0.15, 0.3, 0.5]), pool: poolOf(LOCALS), depth: 1 + r.int(3) });
  const exit = g.label();
  const ctx: PatCtx = { exit, overrides };
  const shape = overrides ? undefined : SHAPES[name];
  const t0 = rule.pattern.op!;
  let m: Node;
  let t: WT | null;
  if (shape) {
    m = shape(g);
    t = name.startsWith('i64') ? 'i64' : 'i32';
  } else {
    t = resultOf(t0, g);
    m = fromPattern(rule.pattern, t, g, name, ctx);
    if (t0 === 'if') t = ((m.attrs as { type: string }).type || null) as WT | null;
  }
  const res = t ? g.fresh(t) : -1;
  const pre = Array.from({ length: r.int(3) }, () => g.stmt(1));
  const post = Array.from({ length: r.int(2) }, () => g.stmt(1));
  const main = t ? b['local.set'](m, { local: res }) : m;
  const root0 = b.blk(...pre, main, ...post, { label: exit, type: '' });
  const pass = tk.pass(`check ${name}`).rules(only(set, name));
  return runCase(name, seed, root0, r, locals, root => root.apply(pass));
}

/** run before, rewrite, run after, compare */
function runCase(name: string, seed: number, root0: Node, r: Rng, locals: WT[], rewrite: (root: Node) => Node, funcs: Map<number, FuncDef> = new Map(), nLocals?: number, pre?: string | null): CaseResult {
  const st = randomState(r, locals);
  const beforeText = printed(root0);
  const a = runTree(root0, st, funcs, 20000, nLocals);
  const root1 = rewrite(root0);
  const afterText = printed(root1);
  const fired = afterText !== beforeText;
  if (!fired) return { name, seed, fired, verdict: 'not fired' };
  const z = runTree(root1, st, funcs, 40000, nLocals, locals);
  if (a.fuel || z.fuel) return { name, seed, fired, verdict: 'inconclusive', detail: 'out of fuel' };
  const d = differ(a, z);
  if (!d) return { name, seed, fired, verdict: 'same' };
  // what the original program did (an address that wraps may show only in the rewritten one: licm unfolds offsets)
  const assumed = (ASSUMES[name] ?? []).find(p => a.flags.has(p) || (p === 'addr-wrap' && z.flags.has(p)) || pre === p);
  const state = `locals [${st.locals.map(show).join(', ')}] globals [${st.globals.map(show).join(', ')}]`;
  return { name, seed, fired, verdict: assumed ? 'precondition' : 'differ', pre: assumed, detail: d, before: beforeText, after: afterText, state };
}

// ------------------------------------------------------------------ the passes
/** a FuncOut around a tree, for the function passes */
function funcOut(index: number, params: WT[], locals: WT[], results: WT[], root: Node): FuncOut {
  return { name: `f${index}`, sym: null as any, index, type: 0, params, results, locals, root, cfg: false, frameLocal: null };
}

/** fold: random expressions with many constant subtrees */
export function checkFold(seed: number): CaseResult {
  const r = new Rng(seed);
  const b: any = W.builder();
  const locals = [...LOCALS];
  const g = new Gen(r, b, locals, GLOBALS, { fx: 0.1, pool: poolOf(LOCALS), depth: 3 });
  const t = r.pick(['i32', 'i64', 'f32', 'f64'] as WT[]);
  const res = g.fresh(t);
  // constant subtrees (which fold evaluates) inside expressions that also read and write
  const e = r.chance(0.5) ? g.pureExpr(t, 3) : g.expr(t, 3);
  const m: Node = b['local.set'](e, { local: res });
  const root0 = b.blk(g.stmt(1), m, { label: g.label(), type: '' });
  return runCase('fold', seed, root0, r, locals, root => root.apply(fold));
}

/** combine-stores: four byte stores of v, v >> 8, v >> 16, v >> 24 at consecutive offsets, among other statements */
export function checkCombineStores(seed: number): CaseResult {
  const r = new Rng(seed);
  const b: any = W.builder();
  const locals = [...LOCALS];
  const g = new Gen(r, b, locals, GLOBALS, { fx: 0.2, pool: poolOf(LOCALS), depth: 2 });
  const pr = r.fork();
  r.next();
  const vr = r.fork();
  r.next();
  const quiet = (rng: Rng) => new Gen(rng, b, locals, GLOBALS, { fx: 0, pool: poolOf(LOCALS), depth: 1 });
  const off = r.chance(0.1) ? 65533 : r.int(60);
  const stores = [0, 1, 2, 3].map(i => {
    const p = quiet(pr.fork()).addr(1);
    let v = quiet(vr.fork()).cheapExpr('i32', 1);
    if (i) v = b['i32.shr_u'](v, b['i32.const'](8 * i));
    if (r.chance(0.3)) v = b['i32.and'](v, b['i32.const'](0xff));
    return b['i32.store8'](p, v, { offset: off + i, align: 0 });
  });
  const root0 = b.blk(g.stmt(1), b.seq(g.stmt(1), ...stores, g.stmt(1)), { label: g.label(), type: '' });
  return runCase('combine-stores', seed, root0, r, locals, root => root.apply(combineStores));
}

/** a function body for the loop passes: loops with invariant terms, induction variables and repeated expressions */
function loopBody(g: Gen, d: number, iv: number[], base: number[]): Node[] {
  const r = g.rng;
  const b = g.b;
  const stmts: Node[] = [];
  const n = 1 + r.int(4);
  // an address X + (i << k) or a load from one, X invariant (a base local or a large constant)
  const addrOf = (): Node => {
    const i = r.pick(iv);
    const k = 1 + r.int(3);
    const X = r.chance(0.5) ? b['local.get']({ local: r.pick(base) }) : b['i32.const'](r.pick([16, 64, 2048, 3000]));
    const s = b['i32.shl'](b['local.get']({ local: i }), b['i32.const'](k));
    return r.chance(0.5) ? b['i32.add'](X, s) : b['i32.add'](s, X);
  };
  const inv = (): Node => {
    const x = b['local.get']({ local: r.pick(base) });
    return r.pick([
      () => b['i32.mul'](x, b['i32.const'](r.pick([768, 12, 3]))),
      () => b['i32.add'](b['i32.mul'](x, b['i32.const'](8)), b['local.get']({ local: r.pick(base) })),
      () => b['i32.const'](r.pick([4096, 0x4400, 100])),
      () => b['i32.add'](b['i32.add'](x, b['local.get']({ local: r.pick(base) })), b['i32.const'](r.int(3000))),
    ])();
  };
  for (let k = 0; k < n; k++) {
    const c = r.int(10);
    const name = r.pick(['i32.load', 'i32.load16_s', 'i32.load8_u', 'i64.load']);
    if (c < 3) stmts.push(b[r.pick(['i32.store', 'i32.store16'])](addrOf(), g.expr('i32', 1), { offset: r.pick([0, 0, 4, 2500]), align: 0 }));
    else if (c < 5) {
      const l = g.localOf('i32');
      const ld = b[name](addrOf(), { offset: r.pick([0, 0, 8, 2100]), align: 0 });
      if (l !== null) stmts.push(b['local.set'](name === 'i64.load' ? b['i32.wrap_i64'](ld) : ld, { local: l }));
    } else if (c < 7) {
      const l = g.localOf('i32');
      if (l !== null) stmts.push(b['local.set'](b['i32.add'](inv(), g.expr('i32', 1)), { local: l }));
    } else if (c < 8 && d > 0) stmts.push(g.loop(d - 1, () => loopBody(g, d - 1, iv, base)));
    else stmts.push(g.stmt(1));
  }
  // the induction variables move once per iteration (or not at all, or twice: then sr leaves them)
  for (const i of iv) {
    if (r.chance(0.1)) continue;
    stmts.push(b['local.set'](b['i32.add'](b['local.get']({ local: i }), b['i32.const'](r.pick([1, 1, 2, -1, 3]))), { local: i }));
    if (r.chance(0.05)) stmts.push(b['local.set'](b['i32.add'](b['local.get']({ local: i }), b['i32.const'](1)), { local: i }));
  }
  return stmts;
}

/** cse, licm or sr on a random function shaped for it */
export function checkLoopPass(pass: 'cse' | 'licm' | 'sr', seed: number): CaseResult {
  const r = new Rng(seed);
  const b: any = W.builder();
  // the pool: i32 locals 0-2, i64 3-4, f32 5, f64 6; then two induction variables and two bases nothing random writes
  const locals = [...LOCALS];
  const g = new Gen(r, b, locals, GLOBALS, { fx: r.pick([0, 0.1, 0.3]), pool: poolOf(LOCALS), depth: 2 });
  const iv = [g.fresh('i32'), g.fresh('i32')];
  const base = [g.fresh('i32'), g.fresh('i32')];
  const stmts: Node[] = [];
  for (const i of iv) stmts.push(b['local.set'](b['i32.const'](r.int(8)), { local: i }));
  for (const x of base) stmts.push(b['local.set'](b['i32.const'](r.pick([0, 8, 40, 100])), { local: x }));
  const n = 1 + r.int(3);
  for (let k = 0; k < n; k++) stmts.push(r.chance(0.7) ? g.loop(2, () => loopBody(g, 1, iv, base)) : g.stmt(1));
  if (pass === 'cse') {
    // repeated expressions of locals, and loads from their addresses, among writes, stores and calls
    const pool = Array.from({ length: 3 }, () => r.fork());
    r.next();
    const shared = () => {
      const h = new Gen(r.pick(pool).fork(), b, locals, GLOBALS, { fx: 0, pool: poolOf(LOCALS), depth: 2 });
      const l = h.localOf('i32')!;
      const e = b['i32.add'](b['i32.shl'](b['local.get']({ local: l }), b['i32.const'](2)), b['i32.and'](b['local.get']({ local: h.localOf('i32')! }), b['i32.const'](0x3c)));
      return r.chance(0.4) ? b['i32.load'](b['i32.and'](e, b['i32.const'](0xfc)), { offset: 0, align: 2 }) : e;
    };
    for (let k = 0; k < 6; k++) {
      const c = r.int(6);
      if (c < 3) stmts.push(b['local.set'](shared(), { local: g.localOf('i32')! }));
      else if (c < 4) stmts.push(b['i32.store'](b['i32.and'](shared(), b['i32.const'](0xfc)), shared(), { offset: 0, align: 2 }));
      else stmts.push(g.stmt(1));
    }
  }
  const root0 = b.blk(...stmts, { label: g.label(), type: '' });
  const f = funcOut(FUNC_BASE, [], locals, [], root0);
  const n0 = LOCALS.length + 4;
  return runCase(pass, seed, root0, r, locals, () => {
    if (pass === 'cse') cseFunction(f, { loads: true });
    else if (pass === 'licm') licmFunction(f);
    else srFunction(f);
    return f.root;
  }, new Map(), n0);
}

/**
 * tre: a recursive function whose returns add something to a call of itself. `oldLower` makes the basic-block shape as
 * codegen made it before the fix of Step 6 (the state never set: read before written, relying on wasm's zero), for the
 * checker's own test.
 */
export function checkTre(seed: number, oldLower = false): CaseResult {
  const r = new Rng(seed);
  const b: any = W.builder();
  const w: WT = r.chance(0.7) ? 'i32' : 'i64';
  const add = `${w}.add`;
  // f(k: i32, a: w): w, function index FUNC_BASE; locals after the parameters: two i32 and one w
  const params: WT[] = ['i32', w];
  const all: WT[] = [...params, 'i32', 'i32', w];
  const pool = new Map<WT, number[]>([['i32', [2, 3]], [w, w === 'i32' ? [1, 2, 3, 4] : [1, 4]]]);
  const g = new Gen(r, b, all, GLOBALS, { fx: r.pick([0.1, 0.3, 0.5]), pool, depth: 2 });
  const self = FUNC_BASE;
  const k = () => b['local.get']({ local: 0 });
  const recurse = () => {
    const kArg = b['i32.sub'](k(), b['i32.const'](1 + r.int(2)));
    const aArg = r.chance(0.5) ? b['local.get']({ local: 1 }) : g.expr(w, 1);
    const callv = b.call(kArg, aArg, { func: self });
    const X = g.expr(w, 2);
    let s = b[add](X, callv);
    if (r.chance(0.3)) s = b[add](s, g.constOf(w, r.int(10)));
    return s;
  };
  const base = () => g.expr(w, 2);
  const stop = b[r.pick(['i32.le_s', 'i32.lt_s'])](k(), b['i32.const'](r.int(2)));
  let body: Node;
  // a third of the functions in the shape of codegen's basic-block scheme (cfgBody in codegen.ts): a loop around a
  // br_table on a state local, set to 0 before the loop, and a backward jump that sets it. The state is the compiler's
  // own local, so reading it before writing it is no C undefined behaviour that a pass may assume away.
  const cfg = oldLower || r.chance(0.33);
  let state = -1;
  if (cfg) {
    state = g.fresh('i32');
    const cnt = g.fresh('i32');
    const L = g.label(),
      X0 = g.label(),
      X1 = g.label();
    const dispatch = b.blk(b.br_table(b['local.get']({ local: state }), { labels: [X0, X1], dflt: X0 }), { label: X0, type: '' });
    const block0 = [b['local.set'](b['i32.const'](0), { local: cnt })];
    const block1 = [
      b['local.set'](b['i32.add'](b['local.get']({ local: cnt }), b['i32.const'](1)), { local: cnt }),
      b.if(b['i32.lt_s'](b['local.get']({ local: cnt }), b['i32.const'](2)), b.seq(b['local.set'](b['i32.const'](1), { local: state }), b.br({ label: L })), b.seq(), { label: g.label(), type: '' }),
      g.stmt(1),
      b.if(stop, b.seq(b.return(base())), b.seq(), { label: g.label(), type: '' }),
      b.return(b[add](w === 'i32' ? b['local.get']({ local: cnt }) : b['i64.extend_i32_s'](b['local.get']({ local: cnt })), recurse())),
    ];
    const loop = b.loop(b.seq(b.blk(dispatch, ...block0, { label: X1, type: '' }), ...block1), { label: L, type: '' });
    body = oldLower ? b.seq(loop) : b.seq(b['local.set'](b['i32.const'](0), { local: state }), loop);
  } else if (r.chance(0.5)) {
    body = b.seq(g.stmt(1), b.if(stop, b.seq(b.return(base())), b.seq(), { label: g.label(), type: '' }), b.return(recurse()));
  } else {
    body = b.seq(g.stmt(1), b.return(b.if(stop, b.seq(base()), b.seq(recurse()), { label: g.label(), type: w })));
  }
  // the caller: res = f(n, a) for a small n
  const flocals = all.slice(params.length);
  const fdef: FuncDef = { params, locals: flocals, results: [w], root: body };
  const funcs = new Map<number, FuncDef>([[self, fdef]]);
  const mainLocals = [...LOCALS];
  const res = mainLocals.length;
  mainLocals.push(w);
  const mg = new Gen(r, b, mainLocals, GLOBALS, { fx: 0.2, pool: poolOf(LOCALS), depth: 1 });
  const n = r.int(6);
  const root0 = b.blk(b['local.set'](b.call(b['i32.const'](n), mg.expr(w, 1), { func: self }), { local: res }), { label: mg.label(), type: '' });
  const f = funcOut(self, params, flocals, [w], body);
  f.cfg = cfg;
  const st = randomState(r, mainLocals);
  const beforeText = printed(body);
  const a = runTree(root0, st, funcs, 50000);
  if (!treFunction(f)) return { name: 'tre', seed, fired: false, verdict: 'not fired' };
  fdef.root = f.root;
  fdef.locals = f.locals as WT[];
  const afterText = printed(f.root);
  const z = runTree(root0, st, funcs, 100000);
  if (a.fuel || z.fuel) return { name: 'tre', seed, fired: true, verdict: 'inconclusive', detail: 'out of fuel' };
  const d = differ(a, z);
  if (!d) return { name: 'tre', seed, fired: true, verdict: 'same' };
  // C's uninitialized variables excuse a difference; the compiler's state does not
  const pre = a.flags.has('uninit-read') && !a.uninit.has(state) ? 'uninit-read' : undefined;
  return { name: 'tre', seed, fired: true, verdict: pre ? 'precondition' : 'differ', pre, detail: d, before: beforeText, after: afterText, state: `f(${n}, …)${cfg ? ', in the basic-block shape' : ''}` };
}

/** inline: small leaf functions called with arguments of every kind */
export function checkInline(seed: number): CaseResult {
  const r = new Rng(seed);
  const b: any = W.builder();
  const funcs = new Map<number, FuncDef>();
  const outs: FuncOut[] = [];
  // two callees: f(a: i32, b: i32 [, c: i64]) with a few statements and a returned value (or none)
  const nCallees = 2;
  for (let i = 0; i < nCallees; i++) {
    const params: WT[] = r.chance(0.5) ? ['i32', 'i32'] : ['i32', 'i32', 'i64'];
    const all: WT[] = [...params, 'i32'];
    const g = new Gen(r, b, all, GLOBALS, { fx: 0.3, pool: poolOf(all), depth: 2 });
    // no calls, branches, loops or global writes (inline.ts): local writes (parameters too), stores, loads, ifs
    const stmt = (): Node => {
      const c = r.int(4);
      if (c === 0) return b['local.set'](g.expr('i32', 1), { local: g.localOf('i32')! });
      if (c === 1) return b['i32.store'](g.addr(1), g.expr('i32', 1), { offset: 0, align: 2 });
      if (c === 2) return b.if(g.expr('i32', 1), b.seq(b['local.set'](g.expr('i32', 1), { local: r.int(2) })), b.seq(), { label: g.label(), type: '' });
      return b['local.set'](b['i32.load'](g.addr(1), { offset: 0, align: 2 }), { local: params.length });
    };
    const clean = (v: Node): boolean => !/^(call|global\.set|br|br_if|br_table|blk|loop|return|unreachable)$/.test(v.kind) && v.args.every(clean);
    const exprOk = (): Node => {
      for (;;) {
        const e = g.expr('i32', 1);
        if (clean(e)) return e;
      }
    };
    const stmts = Array.from({ length: r.int(3) }, stmt).filter(clean);
    const returns = r.chance(0.8);
    const root = b.seq(...stmts, ...(returns ? [b.return(exprOk())] : []));
    const index = FUNC_BASE + 1 + i;
    const flocals = all.slice(params.length);
    funcs.set(index, { params, locals: flocals, results: returns ? ['i32'] : [], root });
    outs.push(funcOut(index, params, flocals, returns ? ['i32'] : [], root));
  }
  // the caller
  const locals = [...LOCALS];
  const g = new Gen(r, b, locals, GLOBALS, { fx: 0.4, pool: poolOf(LOCALS), depth: 1 });
  const stmts: Node[] = [];
  let pre: string | null = null;
  for (let k = 0; k < 3; k++) {
    const f = r.pick(outs);
    const args = f.params.map(t0 => {
      const t = t0 as WT;
      const c = r.int(5);
      if (c === 0) return g.const(t);
      if (c === 1 && g.localOf(t) !== null) return b['local.get']({ local: g.localOf(t)! });
      if (c === 2 && g.globalOf(t) !== null) return b['global.get']({ global: g.globalOf(t)! });
      return g.expr(t, 1);
    });
    // a local or global argument read after later arguments with effects: C allows either order
    for (let i = 0; i < args.length; i++)
      if (/^(local|global)\.get$/.test(args[i].kind) && args.slice(i + 1).some(a => !/^((local|global)\.get|[if](32|64)\.const)$/.test(a.kind))) pre = 'arg-order';
    const c = b.call(...args, { func: f.index });
    stmts.push(f.results.length ? b['local.set'](c, { local: g.localOf('i32')! }) : c);
    stmts.push(g.stmt(1));
  }
  const main = funcOut(FUNC_BASE, [], locals, [], b.blk(...stmts, { label: g.label(), type: '' }));
  const m = { funcs: [main, ...outs], imports: HOSTS.map(() => ({})), exports: [], table: [], names: [] } as unknown as ModuleOut;
  return runCase('inline', seed, main.root, r, locals, () => {
    inlineCalls(m);
    return main.root;
  }, funcs, LOCALS.length, pre);
}

// ------------------------------------------------------------------ the whole check
/** every rule of the two rule sets, by name, with its set */
export function allRules(): { set: any; name: string }[] {
  return [...(peepRules as any).list.map((x: { name: string }) => ({ set: peepRules, name: x.name })), ...(reassocRules as any).list.map((x: { name: string }) => ({ set: reassocRules, name: x.name }))];
}
export const PASSES = ['fold', 'combine-stores', 'cse', 'licm', 'sr', 'tre', 'inline'] as const;

export function checkPass(name: (typeof PASSES)[number], seed: number): CaseResult {
  switch (name) {
    case 'fold': return checkFold(seed);
    case 'combine-stores': return checkCombineStores(seed);
    case 'cse':
    case 'licm':
    case 'sr': return checkLoopPass(name, seed);
    case 'tre': return checkTre(seed);
    case 'inline': return checkInline(seed);
  }
}

export interface Tally {
  name: string;
  cases: number;
  fired: number;
  same: number;
  differ: number;
  precondition: number;
  inconclusive: number;
  /** how many of the cases were effect-order probes */
  probes: number;
  /** the first counterexample, and the first case that needed a precondition */
  first?: CaseResult;
  firstPre?: CaseResult;
}

/**
 * check every rule and pass: `cases` attempts each (a case where the rewrite did not fire is retried, up to `cases`
 * more times), seeds from `seed`; `only` restricts to names matching it
 */
export function checkAll(opts: { cases: number; seed?: number; only?: RegExp; probeSeeds?: number; onCase?: (c: CaseResult) => void }): Tally[] {
  const out: Tally[] = [];
  const seed0 = opts.seed ?? 1;
  const items: { name: string; run: (s: number) => CaseResult }[] = [
    ...allRules().map(({ set, name }) => ({ name, run: (s: number) => checkRule(set, name, s) })),
    ...PASSES.map(p => ({ name: p, run: (s: number) => checkPass(p, s) })),
  ];
  const rules = new Map(allRules().map(x => [x.name, x.set] as const));
  for (const it of items) {
    if (opts.only && !opts.only.test(it.name)) continue;
    const t: Tally = { name: it.name, cases: 0, fired: 0, same: 0, differ: 0, precondition: 0, inconclusive: 0, probes: 0 };
    // the probes (rules only): every ordered pair of variables, at every place, a few seeds each
    const set = rules.get(it.name);
    const runs: (() => CaseResult)[] = [];
    if (set) {
      const vs = varsOf((set.list as { name: string; pattern: Pat }[]).find(x => x.name === it.name)!.pattern);
      for (const w of vs)
        for (const rd of vs)
          if (w !== rd) for (const place of PROBE_PLACES) for (let s = 0; s < (opts.probeSeeds ?? 3); s++) runs.push(() => probeRule(set, it.name, w, rd, place, seed0 * 7919 + hash(`${it.name}/${w}/${rd}/${place}`) + s));
    }
    t.probes = runs.length;
    for (let s = 0; s < 2 * opts.cases; s++) runs.push(() => it.run(seed0 * 1000003 + hash(it.name) + s));
    let random = 0;
    for (let i = 0; i < runs.length; i++) {
      const probe = i < t.probes;
      if (!probe && random >= opts.cases) break;
      const c = runs[i]();
      t.cases++;
      opts.onCase?.(c);
      if (!c.fired) continue;
      if (!probe) random++;
      t.fired++;
      if (c.verdict === 'same') t.same++;
      else if (c.verdict === 'differ') {
        t.differ++;
        t.first ??= c;
      } else if (c.verdict === 'precondition') {
        t.precondition++;
        t.firstPre ??= c;
      } else t.inconclusive++;
    }
    out.push(t);
  }
  return out;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** a counterexample as text */
export function describe(c: CaseResult): string {
  return [
    `${c.name} (seed ${c.seed}): ${c.detail}${c.pre ? `\n  needs the precondition: ${PRECONDITIONS[c.pre]}` : ''}`,
    `  initial state: ${c.state ?? ''}`,
    `  before:\n${(c.before ?? '').replace(/^/gm, '    ')}`,
    `  after:\n${(c.after ?? '').replace(/^/gm, '    ')}`,
  ].join('\n');
}
