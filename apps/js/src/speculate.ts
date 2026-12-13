// speculate.ts — ign to tjs: the first of tjs's two stages, where the engine decides what it assumes about types. In
// step 3 the assumption is fixed: every argument of a function is an int32. A function is translated when every one of
// its values is an int32 or a condition under that assumption (`integerFunctions`); each ign op becomes the tjs op of
// that representation, and each op whose JavaScript result can leave int32 becomes a checked op whose checks say how
// (tjs.ts). Every check continues, when it fails, at one frame state: the function's entry with its arguments.
//
// Which functions qualify is decided over the whole module, optimistically: assume every candidate qualifies, type each
// one under that assumption, drop the ones that fail, and repeat until none fails.
//
// A callee is known without a guard in one case, the one V8's bytecode makes explicit: a function loads it from an
// immutable slot of the context it was created in (`ctx_get … immutable` of `context(closure)`), and the function that
// made that context stored a `closure` into the slot exactly once. V8 marks a slot immutable only when no code can
// assign it again, so the stored closure is the callee for as long as the context lives.
//
// Step 9 replaces the fixed assumption with the feedback each op recorded; the shape of this file stays: a table from
// ign op and operand representations to tjs op.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { declaredParams } from './ir.ts';
import type { IgnIR } from './ir.ts';
import { ARG_REP, ARITH as CHECKED, GENERIC_BINARY, GENERIC_UNARY, Tjs } from './tjs.ts';
import type { Rep, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the type of an ign value in an integer function */
type Ty = 'int' | 'bool';

const ARITH = new Set(['add', 'sub', 'mul', 'div', 'mod', 'bitor', 'bitxor', 'bitand', 'shl', 'sar', 'shr']);
const COMPARE: Record<string, string> = { lt: 'int32_lt', gt: 'int32_gt', le: 'int32_le', ge: 'int32_ge', eq: 'int32_eq', strict_eq: 'int32_eq' };

// ---------------------------------------------------------------- which callee a call names
/** For each function made at exactly one `closure` op: the function that makes it and the context it is closed over. */
export function creationSites(module: ModuleOf<IgnIR>): Map<string, { parent: AnyFn; context: V }> {
  const sites = new Map<string, { parent: AnyFn; context: V }[]>();
  for (const f of module.fns)
    for (const c of f.values('closure') as V[]) {
      const list = sites.get(c.attrs.target) ?? [];
      list.push({ parent: f, context: c.args[0] });
      sites.set(c.attrs.target, list);
    }
  return new Map([...sites].filter(([, l]) => l.length === 1).map(([k, l]) => [k, l[0]]));
}

/** The function a call's callee is known to be, or null. */
export function knownCallee(call: V, sites: Map<string, { parent: AnyFn; context: V }>): string | null {
  const callee = call.args[0] as V;
  if (callee.kind !== 'ctx_get' || !callee.attrs.immutable || callee.attrs.depth !== 0) return null;
  const c = callee.args[0] as V;
  if (c.kind !== 'context' || (c.args[0] as V) !== call.fn.params[0]) return null;
  const site = sites.get(call.fn.name);
  if (!site || site.context.kind !== 'ctx_new') return null;
  const stores = (site.parent.values('ctx_set') as V[]).filter(s => s.args[0] === site.context && s.attrs.depth === 0 && s.attrs.slot === callee.attrs.slot);
  if (stores.length !== 1) return null;
  const stored = stores[0].args[1] as V;
  return stored.kind === 'closure' ? (stored.attrs.target as string) : null;
}

// ---------------------------------------------------------------- which functions are integer functions
export interface IntegerFunctions {
  /** the functions that can be compiled, with the type of each of their values */
  typed: Map<string, Map<V, Ty>>;
  /** the others, and the first reason each fails */
  rejected: Map<string, string>;
  /** the callee of each call in a compiled function */
  callees: Map<V, string>;
}

class Reject extends Error {}

function typeFunction(f: AnyFn, candidates: Set<string>, sites: Map<string, { parent: AnyFn; context: V }>, callees: Map<V, string>): Map<V, Ty> {
  if (f.meta.resumeKind) throw new Reject('a resumable function');
  const ty = new Map<V, Ty>();
  const no = (v: V, why: string): never => {
    throw new Reject(`${v.loc ? `${v.loc.where} ${v.loc.text}: ` : ''}${why}`);
  };
  const [closure, receiver] = f.params as V[];
  for (const p of declaredParams(f) as V[]) ty.set(p, 'int');
  if (receiver.uses.length) no(receiver.uses[0], 'uses `this`');
  const { rpo } = tk.std.depthFirst(f);
  const want = (v: V, a: V, t: Ty): void => {
    const got = ty.get(a);
    if (got !== undefined && got !== t) no(v, `needs ${t === 'int' ? 'an integer' : 'a boolean'} operand, has ${got === 'int' ? 'an integer' : 'a boolean'}`);
    if (got === undefined && a.kind !== 'arg') no(v, `its operand ${a.kind} is not an integer`);
  };
  // block parameters get the type of their incoming values; a loop needs a second pass, so iterate to a fixed point
  for (let changed = true; changed; ) {
    changed = false;
    for (const blk of rpo as Block[]) {
      for (const v of blk.values() as V[]) {
        const k = v.kind;
        let t: Ty | undefined;
        if (k === 'arg') {
          for (const e of incoming(blk, v)) {
            const s = ty.get(e);
            if (s === undefined) continue;
            if (t !== undefined && t !== s) no(v, 'an integer and a boolean meet');
            t = s;
          }
        } else if (k === 'smi') t = 'int';
        else if (k === 'num') t = Number.isInteger(v.attrs.value) && (v.attrs.value | 0) === v.attrs.value ? 'int' : no(v, 'a number constant outside int32');
        else if (ARITH.has(k) || k === 'inc' || k === 'dec' || k === 'neg' || k === 'bitnot' || k === 'to_numeric') {
          for (const a of v.args as V[]) want(v, a, 'int');
          t = 'int';
        } else if (k in COMPARE) {
          for (const a of v.args as V[]) want(v, a, 'int');
          t = 'bool';
        } else if (k === 'not') {
          want(v, v.args[0], 'bool');
          t = 'bool';
        } else if (k === 'to_boolean') t = 'bool';
        else if (k === 'call') {
          const target = knownCallee(v, sites);
          if (!target) no(v, 'the callee is not a function known when compiling');
          else if (!candidates.has(target)) no(v, `calls ${target}, which is not an integer function`);
          else callees.set(v, target);
          if ((v.args[1] as V).kind !== 'oddball' || (v.args[1] as V).attrs.which !== 'undefined') no(v, 'passes a receiver');
          for (const a of v.args.slice(2) as V[]) want(v, a, 'int');
          t = 'int';
        } else if (k === 'context') {
          if (v.args[0] !== closure) no(v, 'reads the context of another function');
        } else if (k === 'ctx_get' || k === 'oddball') {
          // allowed only as the callee and the receiver of a call, which `call` checks; anything else reading them fails
          for (const u of v.uses as V[]) if (u.kind !== 'call') no(u, `reads ${k === 'oddball' ? v.attrs.which : 'a variable of an outer function'}`);
        } else if (k === 'br') want(v, v.own[0], 'bool');
        else if (k === 'ret') want(v, v.own[0], 'int');
        else if (k === 'jump') {
          // nothing to check
        } else no(v, `${k} is outside the integer subset`);
        if (t !== undefined && ty.get(v) !== t) {
          ty.set(v, t);
          changed = true;
        }
      }
    }
  }
  for (const blk of rpo as Block[]) for (const p of blk.params as V[]) if (!ty.has(p)) no(p, 'a value with no integer source');
  return ty;
}

/** the values a block parameter receives: its argument on every incoming edge */
function incoming(blk: Block, p: V): V[] {
  const j = (blk.params as V[]).indexOf(p);
  const out: V[] = [];
  for (const pred of blk.preds as Block[]) for (const e of (pred.terminator as V).edges as { block: Block; args: V[] }[]) if (e.block === blk) out.push(e.args[j]);
  return out;
}

export function integerFunctions(module: ModuleOf<IgnIR>): IntegerFunctions {
  const sites = creationSites(module);
  const candidates = new Set(module.fns.map(f => f.name));
  const rejected = new Map<string, string>();
  for (;;) {
    const typed = new Map<string, Map<V, Ty>>();
    const callees = new Map<V, string>();
    let dropped = false;
    for (const f of module.fns) {
      if (!candidates.has(f.name)) continue;
      try {
        typed.set(f.name, typeFunction(f, candidates, sites, callees));
      } catch (e) {
        if (!(e instanceof Reject)) throw e;
        candidates.delete(f.name);
        rejected.set(f.name, e.message);
        dropped = true;
      }
    }
    if (!dropped) return { typed, rejected, callees };
  }
}

// ---------------------------------------------------------------- ign to tjs
/** the checked op of each ign arithmetic op, and the plain op of each bitwise one */
const CHECKED_OP: Record<string, string> = { add: 'checked_int32_add', sub: 'checked_int32_sub', mul: 'checked_int32_mul', div: 'checked_int32_div', mod: 'checked_int32_mod', shr: 'checked_int32_shr_logical' };
const PLAIN_OP: Record<string, string> = { bitor: 'int32_or', bitxor: 'int32_xor', bitand: 'int32_and', shl: 'int32_shl', sar: 'int32_sar' };

/** What the speculation of one ign value is given: the tjs builder, the value, its operands in tjs, the function's frame
 * state, the type of each ign value, the tjs value of any ign value, and the tjs edge of an ign edge. */
export interface Sx {
  readonly b: B;
  readonly v: V;
  readonly a: V[];
  readonly state: V;
  readonly ty: Map<V, Ty>;
  readonly callees: Map<V, string>;
  of(v: V): V;
  edge(e: { block: Block; args: V[] }): unknown;
}
/** builds the tjs op of an ign value and returns its result (nothing for a terminator) */
export type OpSpeculation = (s: Sx) => V | undefined | void;

const each = <T>(names: Record<string, T>, f: (name: string, x: T) => [string, OpSpeculation]): Record<string, OpSpeculation> => Object.fromEntries(Object.entries(names).map(([n, x]) => f(n, x)));
const checksOfOp = (op: string): string => CHECKED[op].kinds.join(',');

/**
 * The tjs op of each ign op in an integer function, by ign op: step 3's one policy (every value an int32 or a bit, every
 * arithmetic op checked for what can leave int32). Step 9's feedback replaces entries, op by op. The ops a function's
 * typing accepted (typeFunction) and nothing else have an entry; SKIPPED lists the values that need none.
 */
export const SPECULATIONS: Record<string, OpSpeculation> = {
  // ---- constants: typing admitted only int32 numbers
  smi: s => s.b.int32_constant(s.v.attrs.value),
  num: s => s.b.int32_constant(s.v.attrs.value),
  // ---- arithmetic: checked for every way its JavaScript result leaves int32; ++ and -- as ± 1
  ...each(CHECKED_OP, (k, op) => [k, s => s.b[op](s.a[0], s.a[1], s.state, { checks: checksOfOp(op) })]),
  inc: s => s.b.checked_int32_add(s.a[0], s.b.int32_constant(1), s.state, { checks: 'overflow' }),
  dec: s => s.b.checked_int32_sub(s.a[0], s.b.int32_constant(1), s.state, { checks: 'overflow' }),
  neg: s => s.b.checked_int32_neg(s.a[0], s.state, { checks: checksOfOp('checked_int32_neg') }),
  // ---- bitwise: defined on int32, no checks; ~x as x ^ -1; ToNumeric of an int32 is itself
  ...each(PLAIN_OP, (k, op) => [k, s => s.b[op](s.a[0], s.a[1])]),
  bitnot: s => s.b.int32_xor(s.a[0], s.b.int32_constant(-1)),
  to_numeric: s => s.a[0],
  // ---- conditions: comparisons give bits; ToBoolean of a bit is itself, of an int32 its test against zero
  ...each(COMPARE, (k, op) => [k, s => s.b[op](s.a[0], s.a[1])]),
  not: s => s.b.bit_not(s.a[0]),
  to_boolean: s => (s.ty.get(s.v.args[0]) === 'bool' ? s.a[0] : s.b.int32_to_bit(s.a[0])),
  // ---- a call of a known integer function: its declared arguments only (the callee and receiver are its target)
  call: s => s.b.call_int32(...(s.v.args.slice(2) as V[]).map(s.of), { target: s.callees.get(s.v)! }),
  // ---- control
  jump: s => void s.b.jump(s.edge(s.v.edges[0])),
  br: s => void s.b.br(s.of(s.v.own[0]), s.edge(s.v.edges[0]), s.edge(s.v.edges[1])),
  ret: s => void s.b.ret(s.of(s.v.own[0])),
};
/** the ign values with no tjs value of their own: block parameters (made with their block), and a call's callee, its
 * receiver and the context they come from (the call names its target instead) */
const SKIPPED = new Set(['arg', 'context', 'ctx_get', 'oddball']);

export interface Speculation {
  /** the tjs module: one function per integer function of the ign module, with int32 parameters */
  tjs: ModuleOf<TjsIR>;
  /** the ign functions that were not translated, and the first reason each fails */
  rejected: Map<string, string>;
}

/** Translate every integer function of an ign module to tjs. */
export function speculate(module: ModuleOf<IgnIR>): Speculation {
  const { typed, rejected, callees } = integerFunctions(module);
  const tjs = Tjs.module();
  for (const [name, ty] of typed) speculateFunction(tjs, module.fn(name), ty, callees);
  return { tjs, rejected };
}

const repOf = (t: Ty): Rep => (t === 'int' ? 'int32' : 'bit');

function speculateFunction(tjs: ModuleOf<TjsIR>, f: AnyFn, ty: Map<V, Ty>, callees: Map<V, string>): void {
  const declared = declaredParams(f) as V[];
  const fn = tjs.fn(f.name, declared.map(p => p.name ?? null), (b0: unknown, ...params: V[]) => {
    const b = b0 as B;
    const out = new Map<V, V>();
    declared.forEach((p, i) => out.set(p, params[i]));
    // the one frame state of step 3: start the function again, with these arguments
    const state = b.frame_state(...params, { func: f.name, offset: 0, mode: 'restart' });
    const { rpo } = tk.std.depthFirst(f);
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const t = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
      start.set(blk, t);
      const ps = b.params(t, blk.params.length) as V[];
      (blk.params as V[]).forEach((p, i) => {
        ARG_REP.set(ps[i], repOf(ty.get(p)!));
        out.set(p, ps[i]);
      });
    }
    const of = (v: V): V => {
      const r = out.get(v);
      if (!r) throw new Error(`${f.name}: ${v.kind} has no tjs value`);
      return r;
    };
    const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
    for (const blk of rpo as Block[]) {
      b.at(start.get(blk)!);
      for (const v of blk.values() as V[]) {
        if (SKIPPED.has(v.kind)) continue;
        b.origin(v);
        if (v.loc) b.loc(v.loc.where, v.loc.text);
        const speculation = SPECULATIONS[v.kind];
        if (!speculation) throw new Error(`${f.name}: ${v.kind} passed the typing but has no tjs translation`);
        const r = speculation({ b, v, a: (v.args as V[]).map(x => out.get(x)!), state, ty, callees, of, edge });
        if (r) out.set(v, r);
      }
    }
    b.origin();
    b.loc(null);
  });
  fn.meta.reps = declared.map(() => 'int32');
  fn.meta.result = 'int32';
  fn.meta.name = f.name;
}

// ---------------------------------------------------------------- the speculate-nothing policy (CTK-JS-002)
// Every function whose values are all of the number world (numbers, undefined, null, booleans) gets a generic version:
// every ign op becomes a generic op on tagged values, and nothing is assumed, so nothing is checked and nothing
// deoptimizes. Which functions qualify is decided as for the int32 policy, over the whole module to a fixed point: a
// function that calls one that does not qualify does not qualify either.

/** the ign ops of the number world, by the tjs op they become */
const GENERIC_BINARY_OPS = new Set(Object.keys(GENERIC_BINARY));
const GENERIC_UNARY_OPS = new Set(Object.keys(GENERIC_UNARY));
const GENERIC_COMPARE_OPS = new Set(['eq', 'strict_eq', 'lt', 'gt', 'le', 'ge']);
const NUMBER_ODDBALLS = new Set(['undefined', 'null', 'true', 'false']);

/** `typeof x === 'literal'` as V8's TestTypeOf arrives (ref_eq of a typeof and a string constant): the typeof, or null */
export function fusedTypeof(refEq: V): { of: V; literal: string } | null {
  const [a, b] = refEq.args as V[];
  const [t, s] = a.kind === 'typeof' ? [a, b] : [b, a];
  return t.kind === 'typeof' && s.kind === 'str' ? { of: t.args[0] as V, literal: s.attrs.value as string } : null;
}

export interface NumberFunctions {
  /** the functions that get a generic version */
  accepted: Set<string>;
  /** the others, and the first reason each fails */
  rejected: Map<string, string>;
  /** the callee of each call in an accepted function */
  callees: Map<V, string>;
}

/** why a function is outside the number world, or null; `candidates` the functions still assumed to be in it */
function numberWorldProblem(f: AnyFn, candidates: Set<string>, sites: Map<string, { parent: AnyFn; context: V }>, callees: Map<V, string>): string | null {
  if (f.meta.resumeKind) return 'a resumable function';
  const at = (v: V, why: string): string => `${v.loc ? `${v.loc.where} ${v.loc.text}: ` : ''}${why}`;
  const [closure, receiver] = f.params as V[];
  if (receiver.uses.length) return at(receiver.uses[0], 'uses `this`');
  if (f.meta.argv) return 'reads its arguments (a rest parameter or `arguments`)';
  for (const v of f.values() as V[]) {
    const k = v.kind;
    if (k === 'arg' || k === 'jump' || k === 'br' || k === 'ret' || k === 'smi' || k === 'num' || k === 'to_boolean' || k === 'not' || k === 'is') continue;
    if (GENERIC_BINARY_OPS.has(k) || GENERIC_UNARY_OPS.has(k) || GENERIC_COMPARE_OPS.has(k)) continue;
    if (k === 'exp') return at(v, "** (V8's pow is not ported yet: CTK-JS-006)");
    if (k === 'oddball') {
      if (!NUMBER_ODDBALLS.has(v.attrs.which)) return at(v, `the ${v.attrs.which} (a variable before its declaration)`);
      continue;
    }
    if (k === 'ref_eq') {
      const [a, b] = v.args as V[];
      if (fusedTypeof(v) || (a.kind !== 'typeof' && a.kind !== 'str' && b.kind !== 'typeof' && b.kind !== 'str')) continue;
      return at(v, 'compares a string');
    }
    if (k === 'typeof' || k === 'str') {
      // only as one side of `typeof x === 'literal'`
      if ((v.uses as V[]).every(u => u.kind === 'ref_eq' && fusedTypeof(u))) continue;
      return at(v, k === 'typeof' ? 'uses the string typeof gives (strings: CTK-JS-003)' : 'a string (strings: CTK-JS-003)');
    }
    if (k === 'call') {
      const target = knownCallee(v, sites);
      if (!target) return at(v, 'the callee is not a function known when compiling (function values: CTK-JS-003)');
      if (!candidates.has(target)) return at(v, `calls ${target}, which is not in the number world`);
      callees.set(v, target);
      continue;
    }
    if (k === 'context') {
      if (v.args[0] !== closure) return at(v, 'reads the context of another function');
      continue;
    }
    if (k === 'ctx_get') {
      // only as the callee of a call, which `call` checks
      for (const u of v.uses as V[]) if (u.kind !== 'call' || u.args[0] !== v) return at(u, 'reads a variable of an outer function (contexts: CTK-JS-003)');
      continue;
    }
    return at(v, `${k} is outside the number world`);
  }
  return null;
}

/** The functions of a module that get a generic version (the speculate-nothing policy). */
export function numberFunctions(module: ModuleOf<IgnIR>): NumberFunctions {
  const sites = creationSites(module);
  const candidates = new Set(module.fns.map(f => f.name));
  const rejected = new Map<string, string>();
  for (;;) {
    const callees = new Map<V, string>();
    let dropped = false;
    for (const f of module.fns) {
      if (!candidates.has(f.name)) continue;
      const why = numberWorldProblem(f, candidates, sites, callees);
      if (why !== null) {
        candidates.delete(f.name);
        rejected.set(f.name, why);
        dropped = true;
      }
    }
    if (!dropped) return { accepted: candidates, rejected, callees };
  }
}

/** the generic op of each ign op (CTK-JS-002): every operand and result tagged, conditions bits */
const GENERIC_OP: Record<string, string> = Object.fromEntries([...GENERIC_BINARY_OPS].map(k => [k, 'generic_binary']));

/** Translate every function of the number world to tjs under the speculate-nothing policy: generic versions. */
export function speculateGeneric(module: ModuleOf<IgnIR>): Speculation {
  const { accepted, rejected, callees } = numberFunctions(module);
  const tjs = Tjs.module();
  for (const f of module.fns) if (accepted.has(f.name)) speculateGenericFunction(tjs, module, f, callees);
  return { tjs, rejected };
}

function speculateGenericFunction(tjs: ModuleOf<TjsIR>, module: ModuleOf<IgnIR>, f: AnyFn, callees: Map<V, string>): void {
  // the direct entry's parameters: ign's own (closure, receiver, the declared parameters); argv functions are refused
  const fn = tjs.fn(f.name, (f.params as V[]).map(p => p.name ?? null), (b0: unknown, ...params: V[]) => {
    const b = b0 as B;
    const out = new Map<V, V>();
    const bits = new Map<V, V>();
    (f.params as V[]).forEach((p, i) => out.set(p, params[i]));
    const { rpo } = tk.std.depthFirst(f);
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const t = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
      start.set(blk, t);
      const ps = b.params(t, blk.params.length) as V[];
      (blk.params as V[]).forEach((p, i) => {
        ARG_REP.set(ps[i], 'tagged');
        out.set(p, ps[i]);
      });
    }
    const tagged = (v: V): V => {
      const r = out.get(v);
      if (!r) throw new Error(`${f.name}: ${v.kind} has no tjs value`);
      return r;
    };
    /** the value as a condition: the bit an op made, or ToBoolean of the tagged value, here */
    const bit = (v: V): V => bits.get(v) ?? b.generic_to_boolean(tagged(v));
    /** an op that gives a condition: its bit, and the boolean beside it for uses as a value (dce drops it if unused) */
    const condition = (v: V, c: V): void => {
      bits.set(v, c);
      out.set(v, b.bit_to_tagged(c));
    };
    const undef = (): V => b.oddball_constant({ which: 'undefined' });
    const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(tagged));
    for (const blk of rpo as Block[]) {
      b.at(start.get(blk)!);
      for (const v of blk.values() as V[]) {
        const k = v.kind;
        if (k === 'arg' || k === 'context' || k === 'ctx_get' || k === 'typeof' || k === 'str') continue;
        b.origin(v);
        if (v.loc) b.loc(v.loc.where, v.loc.text);
        const a = (i: number): V => tagged(v.args[i] as V);
        if (k === 'smi' || k === 'num') out.set(v, b.tagged_constant({ value: v.attrs.value }));
        else if (k === 'oddball') out.set(v, b.oddball_constant({ which: v.attrs.which }));
        else if (k in GENERIC_OP) out.set(v, b.generic_binary(a(0), a(1), { operator: k }));
        else if (GENERIC_UNARY_OPS.has(k)) out.set(v, b.generic_unary(a(0), { operator: k }));
        else if (GENERIC_COMPARE_OPS.has(k)) condition(v, b.generic_compare(a(0), a(1), { operator: k }));
        else if (k === 'ref_eq') {
          const t = fusedTypeof(v);
          condition(v, t ? b.generic_typeof_is(tagged(t.of), { literal: t.literal }) : b.generic_compare(a(0), a(1), { operator: 'strict_eq' }));
        } else if (k === 'is') condition(v, b.generic_is(a(0), { which: v.attrs.which }));
        else if (k === 'to_boolean') condition(v, bit(v.args[0] as V));
        else if (k === 'not') condition(v, b.bit_not(bit(v.args[0] as V)));
        else if (k === 'call') {
          // the direct entry: no closure object exists yet (undefined), the receiver as given, exactly the callee's
          // declared parameters (undefined for a missing argument; an extra one was evaluated and is dropped)
          const target = callees.get(v)!;
          const declared = declaredParams(module.fn(target)).length;
          const args = (v.args.slice(2) as V[]).map(tagged).slice(0, declared);
          while (args.length < declared) args.push(undef());
          out.set(v, b.call_tagged(undef(), a(1), ...args, { target }));
        } else if (k === 'jump') b.jump(edge(v.edges[0]));
        else if (k === 'br') b.br(bit(v.own[0] as V), edge(v.edges[0]), edge(v.edges[1]));
        else if (k === 'ret') b.ret(tagged(v.own[0] as V));
        else throw new Error(`${f.name}: ${k} passed the number world's test but has no generic translation`);
      }
    }
    b.origin();
    b.loc(null);
  });
  fn.meta.reps = (f.params as V[]).map(() => 'tagged');
  fn.meta.result = 'tagged';
  fn.meta.name = f.name;
}
