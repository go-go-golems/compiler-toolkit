// ir.ts — ign: V8's bytecode as an SSA IR on blocks with parameters (tk.frag.edges). One op per operation a bytecode
// performs on JavaScript values; the registers and the accumulator of the bytecode are gone (translate.ts turns them
// into SSA values), and so are the bytecodes that only move values between them (Ldar, Star, Mov).
//
// Every op has an eval over the values of the process that runs it ("host values"): `add` adds two JavaScript values
// with the host's `+`, `get_named` reads a property of a host object. What an op needs beyond its arguments it asks of
// the context, an `IgnRuntime` (runtime.ts): the global object, how to make a closure, how to call. So `module.run`
// interprets a program with the host's values, objects, collector and library, and is the reference every later
// stage is checked against.
//
// A function of the IR has the parameters (closure, this, a0, a1, …): the function object being run (V8's <closure>
// register), the receiver, and the declared parameters.
//
// Each op that V8 gives a feedback slot keeps its number in `slot`. Nothing reads it yet; the optimizing tier will
// find the recorded types by it.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { IgnRuntime } from './runtime.ts';

/** the value of a variable in its temporal dead zone (V8's "the hole"): never a value a program can see */
export const HOLE: unique symbol = Symbol('the_hole') as never;

const ODDBALLS: Record<string, unknown> = { undefined: undefined, null: null, true: true, false: false, hole: HOLE };

type Rt = IgnRuntime;
const toNumeric = (x: any): any => (typeof x === 'bigint' ? x : +x);

/** the binary operators: V8's Add, Sub, … and their -Smi forms (whose right operand is a `smi` constant here) */
export const BINARY: Record<string, (a: any, b: any) => unknown> = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  mod: (a, b) => a % b,
  exp: (a, b) => a ** b,
  bitor: (a, b) => a | b,
  bitxor: (a, b) => a ^ b,
  bitand: (a, b) => a & b,
  shl: (a, b) => a << b,
  sar: (a, b) => a >> b,
  shr: (a, b) => a >>> b,
};

/** the comparisons: a boolean each */
export const COMPARE: Record<string, (a: any, b: any) => boolean> = {
  eq: (a, b) => a == b,
  strict_eq: (a, b) => a === b,
  lt: (a, b) => a < b,
  gt: (a, b) => a > b,
  le: (a, b) => a <= b,
  ge: (a, b) => a >= b,
};

const UNARY: Record<string, (a: any) => unknown> = {
  inc: a => (typeof a === 'bigint' ? a + 1n : +a + 1),
  dec: a => (typeof a === 'bigint' ? a - 1n : +a - 1),
  neg: a => -a,
  bitnot: a => ~a,
  to_numeric: toNumeric,
};

/** the tests of one value that V8's JumpIf… and Test… bytecodes make */
const IS: Record<string, (a: unknown) => boolean> = {
  null: a => a === null,
  undefined: a => a === undefined,
  nullish: a => a === null || a === undefined,
  true: a => a === true,
  false: a => a === false,
  receiver: a => (typeof a === 'object' && a !== null) || typeof a === 'function',
};

const numeric = tk.fragment('ign-operators').define(ir => {
  for (const [name, f] of Object.entries(BINARY)) ir.op(name, { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([a, b]: unknown[]) => f(a, b) });
  for (const [name, f] of Object.entries(COMPARE)) ir.op(name, { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([a, b]: unknown[]) => f(a, b) });
  for (const [name, f] of Object.entries(UNARY)) ir.op(name, { args: 1, attrs: { slot: 'int' }, effect: 'call', eval: ([a]: unknown[]) => f(a) });
});

export const Ign = tk
  .ir('ign')
  .use(tk.frag.edges, numeric)
  // ---- constants
  .op('smi', { attrs: { value: 'int' }, constant: true, eval: (_, { value }) => value })
  .op('num', { attrs: { value: 'num' }, eval: (_, { value }) => value })
  .op('str', { attrs: { value: 'str' }, eval: (_, { value }) => value })
  .op('oddball', { attrs: { which: 'str' }, eval: (_, { which }) => ODDBALLS[which] })
  // ---- one value
  .op('is', { args: 1, attrs: { which: 'str' }, eval: ([a], { which }) => IS[which](a) })
  .op('to_boolean', { args: 1, eval: ([a]) => !!a })
  .op('not', { args: 1, eval: ([a]) => !a })
  .op('typeof', { args: 1, eval: ([a]) => typeof a })
  .op('ref_eq', { args: 2, eval: ([a, b]) => a === b })
  .op('throw_if_hole', { args: 1, attrs: { key: 'str' }, effect: 'call', result: false, eval: ([a], { key: name }) => {
    if (a === HOLE) throw new ReferenceError(`Cannot access '${name}' before initialization`);
  } })
  // ---- the global object
  .op('global_get', { attrs: { key: 'str', slot: 'int', inside_typeof: 'bool?' }, effect: 'read', eval: (_, { key: name, inside_typeof }, rt: Rt) => rt.globalGet(name, !!inside_typeof) })
  .op('global_set', { args: 1, attrs: { key: 'str', slot: 'int' }, effect: 'write', result: false, eval: ([v], { key: name }, rt: Rt) => rt.globalSet(name, v) })
  // ---- contexts: the objects that hold the variables closures share
  .op('context', { args: 1, eval: ([closure], _, rt: Rt) => rt.contextOf(closure) })
  .op('ctx_new', { args: 1, attrs: { slots: 'int', scope: 'str' }, effect: 'write', eval: ([parent], { slots }, rt: Rt) => rt.newContext(parent, slots) })
  .op('ctx_get', { args: 1, attrs: { slot: 'int', depth: 'int', immutable: 'bool?' }, effect: 'read', eval: ([c], { slot, depth }, rt: Rt) => rt.contextGet(c, depth, slot) })
  .op('ctx_set', { args: 2, attrs: { slot: 'int', depth: 'int' }, effect: 'write', result: false, eval: ([c, v], { slot, depth }, rt: Rt) => rt.contextSet(c, depth, slot, v) })
  .op('closure', { args: 1, attrs: { target: 'str', cell: 'int', flags: 'int' }, effect: 'write', eval: ([c], { target: fn }, rt: Rt) => rt.newClosure(fn, c) })
  // ---- objects
  .op('new_object', { effect: 'write', eval: () => ({}) })
  .op('new_array', { attrs: { slot: 'int' }, effect: 'write', eval: () => [] })
  .op('get_named', { args: 1, attrs: { key: 'str', slot: 'int' }, effect: 'call', eval: ([o], { key: name }) => (o as any)[name] })
  .op('set_named', { args: 2, attrs: { key: 'str', slot: 'int' }, effect: 'call', result: false, eval: ([o, v], { key: name }, rt: Rt) => rt.set(o, name, v) })
  .op('get_keyed', { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([o, k]) => (o as any)[k as any] })
  .op('set_keyed', { args: 3, attrs: { slot: 'int' }, effect: 'call', result: false, eval: ([o, k, v], _, rt: Rt) => rt.set(o, k, v) })
  // ---- calls: (callee, receiver, arguments…)
  .op('call', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([callee, receiver, ...args], _, rt: Rt) => rt.call(callee, receiver, args) })
  // ---- leaving a function by an exception
  .op('throw', { args: '*', terminator: true, control: ([v]) => {
    throw v;
  } });

export type IgnIR = typeof Ign;
