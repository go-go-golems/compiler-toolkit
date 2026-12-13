// rtq-harness.ts — runtime code against the host (the rtq document §9): each builtin, run on mid's interpreter, as
// WebAssembly and as native code, must give what the host's own operation gives, on a grid and on seeded random inputs.
//
// The engines differ in how a value crosses into them (mid's interpreter holds an f64 as its bits and an i64 as a
// BigInt; the native host's line protocol carries bit patterns only) and none of them can be handed a HeapNumber
// made outside it. So every check goes through a probe: a test-only runtime function, built with the library beside the
// builtins, that makes the operands from doubles (a Smi when the value is one, or, when asked, a HeapNumber even for an
// integral value, as V8's float paths make), calls the builtin, and describes the result as machine values: a kind, a
// double, and the allocation pointer after the call. Every engine runs the same probe calls, and only machine values
// cross. Each probe starts the allocation space again, so the pointer says how much the probe and the builtin
// allocated: one HeapNumber for each boxed operand and one for a HeapNumber result, no more; and a result the probe
// describes as a HeapNumber or an Oddball has that object's map.

import { NATIVE_DIR } from '@go-go-golems/ctk-run/instance';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import type { MidType } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { buildHost, buildRuntime, compileToSo, hostTarget } from '@go-go-golems/ctk-run/native';
import { GLOBAL, HEAP_NUMBER_MAP, LAYOUT, RuntimeModule, SIZE, defineInitHeap, defineNumberAdd, defineNumberArithmetic, defineNumberComparisons, defineNumberConversions, fieldsOf, interpreterContext, isSmiNumber } from '../src/index.ts';
import type { Rt, Tagging } from '../src/index.ts';
import { rng } from './rng.ts';

type V = AnyValue;

/** what a probe says a result is: its kind, then its value as a double (an Oddball's ToNumber, an int32's value) */
export const KIND = { smi: 0, heapNumber: 1, undefined: 2, null: 3, true: 4, false: 5, int32: 6 } as const;
const KIND_NAME = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [v, k])) as Record<number, string>;

/** a builtin under test: its operands (Numbers, or a raw double), its result (a tagged value, or an int32), the host's
 * operation, and V8's rule for when the result is a Smi (given the operands' values, each a Smi or not) */
export interface Spec {
  builtin: string;
  operands: 'number' | 'number2' | 'f64';
  /** a tagged value, an int32, or an rtq bool (0 or 1) */
  result: 'tagged' | 'i32' | 'bool';
  host: (...xs: any[]) => number | boolean;
  /** the generic builtins: operands are any value of the number world (oddballs too), and neither the representation of
   * the result nor what was allocated is checked (ToNumber of an oddball, then the Number builtin, allocate as they go) */
  generic?: boolean;
  /** whether the result is a Smi; by default, when every operand is a Smi and the result's value is one */
  smi?: (t: Tagging, xs: number[], smis: boolean[]) => boolean;
  /** which operand values the builtin takes (SmiModulus: Smis only) */
  accepts?: (t: Tagging, operands: Operand[]) => boolean;
}
/** an operand: its value, and whether to box it even when a Smi could hold it */
export interface Operand {
  value: number | Oddball;
  box: boolean;
}
/** the oddballs as JavaScript values */
export type Oddball = undefined | null | boolean;
export const ODDBALLS: Oddball[] = [undefined, null, true, false];
/** how a probe's operand flag says what to make: 0 a number as Float64ToNumber makes it, 1 a HeapNumber, 2… an oddball */
const operandKind = (o: Operand): number => (typeof o.value === 'number' ? (o.box ? 1 : 0) : KIND[String(o.value) as keyof typeof KIND]);

const defaultSmi = (t: Tagging, _xs: number[], smis: boolean[], result: number): boolean => smis.every(Boolean) && isSmiNumber(result, t);

/** the builtins of phase 1 and NumberAdd, with the host's operations */
export const SPECS: Spec[] = [
  { builtin: 'NumberAdd', operands: 'number2', result: 'tagged', host: (x, y) => x + y },
  { builtin: 'NumberSubtract', operands: 'number2', result: 'tagged', host: (x, y) => x - y },
  { builtin: 'NumberMultiply', operands: 'number2', result: 'tagged', host: (x, y) => x * y },
  { builtin: 'NumberDivide', operands: 'number2', result: 'tagged', host: (x, y) => x / y },
  {
    builtin: 'SmiModulus',
    operands: 'number2',
    result: 'tagged',
    host: (x, y) => x % y,
    accepts: (t, ops) => ops.every(o => !o.box && isSmiNumber(o.value as number, t)),
    smi: (t, xs) => isSmiNumber(xs[0] % xs[1], t),
  },
  { builtin: 'NumberLessThan', operands: 'number2', result: 'tagged', host: (x, y) => x < y },
  { builtin: 'NumberLessThanOrEqual', operands: 'number2', result: 'tagged', host: (x, y) => x <= y },
  { builtin: 'NumberGreaterThan', operands: 'number2', result: 'tagged', host: (x, y) => x > y },
  { builtin: 'NumberGreaterThanOrEqual', operands: 'number2', result: 'tagged', host: (x, y) => x >= y },
  { builtin: 'NumberEqual', operands: 'number2', result: 'tagged', host: (x, y) => x == y },
  { builtin: 'NumberToInt32', operands: 'number', result: 'i32', host: x => x | 0 },
  { builtin: 'Float64ToNumber', operands: 'f64', result: 'tagged', host: x => x, smi: (t, xs) => isSmiNumber(xs[0], t) },
];

/** the generic builtins of runtime/generic.rtq (CTK-JS-002), with the host's operations: on any value of the number world */
const generic = (builtin: string, operands: 'number' | 'number2', result: Spec['result'], host: Spec['host']): Spec => ({ builtin, operands, result, host, generic: true });
const TYPEOF_KIND: Record<string, number> = { number: 0, undefined: 1, boolean: 2, object: 3 };
export const GENERIC_SPECS: Spec[] = [
  generic('ToNumber', 'number', 'tagged', x => +x),
  generic('ToBoolean', 'number', 'bool', x => !!x),
  generic('TypeofKind', 'number', 'i32', x => TYPEOF_KIND[typeof x]),
  generic('GenericAdd', 'number2', 'tagged', (x, y) => x + y),
  generic('GenericSubtract', 'number2', 'tagged', (x, y) => x - y),
  generic('GenericMultiply', 'number2', 'tagged', (x, y) => x * y),
  generic('GenericDivide', 'number2', 'tagged', (x, y) => x / y),
  generic('GenericModulus', 'number2', 'tagged', (x, y) => x % y),
  generic('GenericIncrement', 'number', 'tagged', x => +x + 1),
  generic('GenericDecrement', 'number', 'tagged', x => +x - 1),
  generic('GenericNegate', 'number', 'tagged', x => -x),
  generic('GenericBitwiseAnd', 'number2', 'tagged', (x, y) => x & y),
  generic('GenericBitwiseOr', 'number2', 'tagged', (x, y) => x | y),
  generic('GenericBitwiseXor', 'number2', 'tagged', (x, y) => x ^ y),
  generic('GenericBitwiseNot', 'number', 'tagged', x => ~x),
  generic('GenericShiftLeft', 'number2', 'tagged', (x, y) => x << y),
  generic('GenericShiftRight', 'number2', 'tagged', (x, y) => x >> y),
  generic('GenericShiftRightLogical', 'number2', 'tagged', (x, y) => x >>> y),
  generic('GenericLessThan', 'number2', 'bool', (x, y) => x < y),
  generic('GenericLessThanOrEqual', 'number2', 'bool', (x, y) => x <= y),
  generic('GenericGreaterThan', 'number2', 'bool', (x, y) => x > y),
  generic('GenericGreaterThanOrEqual', 'number2', 'bool', (x, y) => x >= y),
  generic('GenericEqual', 'number2', 'bool', (x, y) => x == y),
  generic('GenericStrictEqual', 'number2', 'bool', (x, y) => x === y),
];

const arity = (s: Spec): number => (s.operands === 'number2' ? 2 : 1);

// ---------------------------------------------------------------- the module: builtins and probes
/** a probe's parameters: per Number operand its value and whether to box it; a raw double for f64 */
const probeParams = (s: Spec): MidType[] => (s.operands === 'f64' ? ['f64'] : Array.from({ length: arity(s) }, () => ['f64', 'i32'] as MidType[]).flat());

/** the result described as (kind, value, top): `top` the allocation pointer */
function describe(rt: Rt, t: V, top: V): void {
  const b = rt.b as Record<string, (...a: unknown[]) => V>;
  const f = fieldsOf(rt.tagging);
  const smi = rt.label('Smi');
  const heapObject = rt.label('HeapObject');
  rt.branch(rt.isSmi(t), smi, heapObject);
  rt.bind(smi);
  rt.ret(rt.int32(KIND.smi), rt.smiToFloat64(t), top);
  rt.bind(heapObject);
  const heapNumber = rt.label('HeapNumber');
  const oddball = rt.label('Oddball');
  rt.branch(rt.compareTagged('eq', rt.loadMap(t), rt.taggedConst(HEAP_NUMBER_MAP)), heapNumber, oddball);
  rt.bind(heapNumber);
  rt.ret(rt.int32(KIND.heapNumber), rt.heapNumberValue(t), top);
  rt.bind(oddball);
  rt.ret(b['i32.add'](rt.loadInt32Field(t, f.oddballKind), rt.int32(KIND.undefined)), rt.loadFloat64Field(t, f.oddballToNumber), top);
}

/** an operand from a double and a kind (operandKind): a HeapNumber for kind 1, an oddball for kinds 2 to 5, else what
 * Float64ToNumber makes */
function operand(rt: Rt, x: V, kind: V): V {
  const b = rt.b as Record<string, (...a: unknown[]) => V>;
  const done = rt.label('operand', [rt.module.tagged]);
  const boxed = rt.label('boxed');
  const canonical = rt.label('canonical');
  const notNumber = rt.label('not_number');
  rt.branchOut(b['i32.ge_u'](kind, rt.int32(KIND.undefined)), notNumber);
  rt.branch(kind, boxed, canonical);
  rt.bind(boxed);
  rt.goto(done, rt.allocateHeapNumber(x));
  rt.bind(canonical);
  rt.goto(done, rt.float64ToNumber(x));
  rt.bind(notNumber);
  for (const name of ['undefined', 'null', 'true'] as const) {
    const it = rt.label(name);
    const next = rt.label(`not_${name}`);
    rt.branch(b['i32.eq'](kind, rt.int32(KIND[name])), it, next);
    rt.bind(it);
    rt.goto(done, rt.oddball(name));
    rt.bind(next);
  }
  rt.goto(done, rt.oddball('false'));
  return rt.bind(done)[0];
}

/** the Number builtins as number.ts builds them */
export function defineLibraryBuiltins(m: RuntimeModule): void {
  defineNumberAdd(m);
  defineNumberArithmetic(m);
  defineNumberComparisons(m);
  defineNumberConversions(m);
}

/** a runtime module with the builtins `define` makes (by default number.ts's), InitHeap, and a probe per spec */
export function buildProbeModule(tagging: Tagging, define: (m: RuntimeModule) => void = defineLibraryBuiltins, specs: readonly Spec[] = SPECS) {
  const m = new RuntimeModule(tagging);
  define(m);
  defineInitHeap(m);
  for (const s of specs)
    m.builtin(`Probe_${s.builtin}`, probeParams(s), ['i32', 'f64', 'i32'], (rt, ...ps) => {
      const b = rt.b as Record<string, (...a: unknown[]) => V>;
      // every probe starts the allocation space again: what it allocated before is dead
      b['global.set'](rt.int32(LAYOUT.allocationStart), { global: GLOBAL.top });
      const args = s.operands === 'f64' ? [ps[0]] : Array.from({ length: arity(s) }, (_, k) => operand(rt, ps[2 * k], ps[2 * k + 1]));
      const r = rt.call(s.builtin, ...args);
      const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
      if (s.result === 'i32') rt.ret(rt.int32(KIND.int32), b['f64.convert_i32_s'](r), top);
      else if (s.result === 'bool') rt.ret(b['i32.sub'](rt.int32(KIND.false), r), rt.float64(0), top);
      else describe(rt, r, top);
    });
  const out = m.finish();
  out.ir.apply(tk.std.verifySSA);
  return { ...out, runtime: m };
}

// ---------------------------------------------------------------- engines
/** one probe call: its function and its arguments as JavaScript numbers (doubles and int32 flags) */
export type Call = [probe: string, args: number[]];
/** what a probe returns: the result's kind and value, the allocation pointer after the call */
export type Outcome = [kind: number, value: number, top: number];
export interface Engine {
  name: string;
  /** the outcome of each call, in order */
  run(calls: Call[]): Outcome[];
}

const bitsOf = (x: number): bigint => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x, true);
  return dv.getBigUint64(0, true);
};
const doubleOf = (bits: bigint): number => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setBigUint64(0, BigInt.asUintN(64, bits), true);
  return dv.getFloat64(0, true);
};

export function interpreterEngine(built: ReturnType<typeof buildProbeModule>): Engine {
  const { ir, names, runtime } = built;
  const ctx = interpreterContext(ir, names);
  ir.run('InitHeap', [], ctx);
  return {
    name: 'interpreter',
    run: calls =>
      calls.map(([probe, args]) => {
        const types = runtime.sig(probe).params;
        const [kind, value, top] = ir.run(probe, args.map((a, k) => (types[k] === 'f64' ? bitsOf(a) : a)), ctx) as [number, bigint, number];
        return [kind, doubleOf(value), top];
      }),
  };
}

const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, unknown> } } }).WebAssembly;

export function wasmEngine(built: ReturnType<typeof buildProbeModule>): Engine {
  const exports = new W.Instance(new W.Module(encode(emitModule(built.module, built.ir).module))).exports as Record<string, (...a: number[]) => unknown>;
  exports.InitHeap();
  return { name: 'WebAssembly', run: calls => calls.map(([probe, args]) => exports[probe](...args) as Outcome) };
}

/** why the native engine cannot run here, or false */
export const NO_NATIVE =
  process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch) ? `no native backend for ${process.platform} ${process.arch}` : spawnSync(process.env['CC'] || 'cc', ['--version']).status !== 0 ? 'no C compiler' : false;

/** the module as a shared object, run by ctk-run's native host: every call of a batch in one session */
export function nativeEngine(built: ReturnType<typeof buildProbeModule>, tag: string): Engine {
  // the checkout's own directory (src/native.ts): another worktree's runtime may have another ABI
  const dir = NATIVE_DIR;
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const host = buildHost(dir);
  const so = join(dir, `rtq-${tag}-${process.pid}.so`);
  compileToSo({ module: built.module, ir: built.ir.clone() }, so, dir, { target: hostTarget() });
  const name = (n: string) => `x${Buffer.from(n).toString('hex')}`;
  const { runtime } = built;
  return {
    name: `native ${process.arch}`,
    run: calls => {
      const lines = [`instantiate 0 ${so}`, `invoke 0 ${name('InitHeap')}`];
      for (const [probe, args] of calls) {
        const types = runtime.sig(probe).params;
        lines.push(`invoke 0 ${name(probe)} ${args.map((a, k) => (types[k] === 'f64' ? bitsOf(a) : BigInt.asUintN(64, BigInt(a))).toString(16)).join(' ')}`);
      }
      const out = spawnSync(host, [], { input: lines.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 26 }).stdout.trim().split('\n');
      assert.equal(out[0], 'ok', `the host did not load the module: ${out[0]}`);
      assert.equal(out[1], 'ok', `InitHeap: ${out[1]}`);
      return out.slice(2).map((line, i) => {
        const m = /^ok ([0-9a-f]+) ([0-9a-f]+) ([0-9a-f]+)$/.exec(line);
        if (!m) throw new Error(`${calls[i][0]}(${calls[i][1]}): the host answered ${line}`);
        const int32 = (hex: string) => Number(BigInt.asIntN(32, BigInt(`0x${hex}`)));
        return [int32(m[1]), doubleOf(BigInt(`0x${m[2]}`)), int32(m[3])];
      });
    },
  };
}

// ---------------------------------------------------------------- inputs and the check
/** the grid: both Smi ranges' bounds and their neighbours, integers past int32, fractions, -0, the special values */
export const GRID = [
  0, -0, 1, -1, 2, 3, -7, 10, 0.5, -2.25, 1.5, -1.5, 2.5,
  2 ** 30 - 1, -(2 ** 30), 2 ** 30, -(2 ** 30) - 1, 2 ** 31 - 1, -(2 ** 31), 2 ** 31, -(2 ** 31) - 1, 2 ** 32, 2 ** 32 + 5, -(2 ** 32) - 3.75,
  2 ** 53, 2 ** 63, 2 ** 64 + 4096, 1e21, 4294967296.5, NaN, Infinity, -Infinity, 1e308, -1e308, Number.MIN_VALUE, -Number.MIN_VALUE,
];

/** seeded random doubles: int32s, near the Smi bounds, fractions, large magnitudes, the special values */
export function randomValues(seed: number, count: number): number[] {
  const r = rng(seed);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    switch (r.int(6)) {
      case 0:
        out.push(Math.floor(r.next() * 2 ** 32) | 0);
        break;
      case 1:
        out.push(r.pick([2 ** 30, 2 ** 31]) * r.pick([1, -1]) + r.int(9) - 4);
        break;
      case 2:
        out.push((r.next() - 0.5) * 2 ** r.int(40));
        break;
      case 3:
        out.push(r.int(41) - 20);
        break;
      case 4:
        out.push((r.next() < 0.5 ? 1 : -1) * 2 ** (r.int(120) - 20) * (1 + r.next()));
        break;
      default:
        out.push(r.pick([0, -0, NaN, Infinity, -Infinity, 1e308, Number.MIN_VALUE]));
    }
  }
  return out;
}

/** the operand lists of a spec: every value of `values` (pairs: every pair), each also boxed when it is an integer; for
 * a generic builtin, the oddballs among the values */
export function operandLists(s: Spec, t: Tagging, values: number[], pairs: [number, number][] | null = null): Operand[][] {
  const variants = (x: number | Oddball): Operand[] => (typeof x === 'number' && s.operands !== 'f64' && isSmiNumber(x, t) ? [{ value: x, box: false }, { value: x, box: true }] : [{ value: x, box: false }]);
  if (s.generic) {
    values = [...values, ...(ODDBALLS as never[])];
    if (pairs) pairs = [...pairs, ...ODDBALLS.flatMap(o => [[o, 1], [2.5, o], [o, o]] as never[])];
  }
  const lists: Operand[][] = [];
  if (arity(s) === 1) for (const x of values) lists.push(...variants(x).map(o => [o]));
  else for (const [x, y] of pairs ?? values.flatMap(x => values.map(y => [x, y] as [number, number]))) for (const a of variants(x)) for (const b of variants(y)) lists.push([a, b]);
  return lists.filter(ops => !s.accepts || s.accepts(t, ops));
}

/** a value as a test message shows it: -0 as -0 */
const num = (x: unknown): string => (Object.is(x, -0) ? '-0' : String(x));
const show = (ops: Operand[]): string => ops.map(o => `${num(o.value)}${o.box ? ' (boxed)' : ''}`).join(', ');

/** run a spec's operand lists on an engine and check every result against the host; returns how many were checked */
export function checkAgainstHost(engine: Engine, t: Tagging, s: Spec, lists: Operand[][]): number {
  const calls: Call[] = lists.map(ops => [`Probe_${s.builtin}`, s.operands === 'f64' ? [ops[0].value as number] : ops.flatMap(o => [typeof o.value === 'number' ? o.value : 0, operandKind(o)])]);
  const results = engine.run(calls);
  results.forEach(([kind, value, top], i) => {
    const ops = lists[i];
    const xs = ops.map(o => o.value) as number[];
    const want = s.host(...xs);
    const where = `${engine.name}, ${t.name} tagging: ${s.builtin}(${show(ops)})`;
    // the heap: a HeapNumber for each operand that is one and for a HeapNumber result, nothing else
    const boxedOperands = s.operands === 'f64' ? 0 : ops.filter(o => o.box || (typeof o.value === 'number' && !isSmiNumber(o.value, t))).length;
    const boxes = boxedOperands + (kind === KIND.heapNumber ? 1 : 0);
    if (!s.generic) assert.equal(top, LAYOUT.allocationStart + boxes * SIZE.heapNumber, `${where}: allocated ${top - LAYOUT.allocationStart} bytes, want ${boxes} HeapNumbers`);
    if (typeof want === 'boolean') {
      assert.equal(KIND_NAME[kind], String(want), `${where}: ${KIND_NAME[kind]}, want ${want}`);
      return;
    }
    if (s.result === 'i32') {
      assert.equal(kind, KIND.int32, where);
      assert.ok(Object.is(value, want), `${where}: ${num(value)}, want ${num(want)}`);
      return;
    }
    assert.ok(kind === KIND.smi || kind === KIND.heapNumber, `${where}: ${KIND_NAME[kind]}, want the number ${num(want)}`);
    assert.ok(Object.is(value, want), `${where}: ${KIND_NAME[kind]} ${num(value)}, want ${num(want)}`);
    if (s.generic) return;
    const smis = ops.map(o => !o.box && isSmiNumber(o.value as number, t));
    const smi = s.smi ? s.smi(t, xs, smis) : defaultSmi(t, xs, smis, want);
    assert.equal(KIND_NAME[kind], smi ? 'smi' : 'heapNumber', `${where}: ${KIND_NAME[kind]} ${num(value)}`);
  });
  return results.length;
}
