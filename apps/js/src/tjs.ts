// tjs.ts — tjs, the typed JavaScript IR: JavaScript operations at a stated representation, between ign (no types) and
// mid (machine words). Every assumption about a type is an op here, so passes can see, remove and move them, and every
// op has an eval, so a tjs function runs on the toolkit's interpreter like ign and mid do.
//
//   representations   every value is tagged, int32, float64 or bit (`v.rep`); block parameters carry theirs in ARG_REP,
//                     a function's parameters in `fn.meta.reps`, its result in `fn.meta.result` (set by the policy). Step 3 uses int32 and bit only.
//   checked ops       `checked_int32_add(a, b, fs) {checks}`: the machine operation, guarded by the checks its `checks`
//                     attribute lists (overflow, zero, minus_zero, remainder, unsigned). The last argument is the frame
//                     state a failed check continues from. A pass that proves a check impossible removes it from the
//                     list; with none left the op becomes its plain form (`int32_add(a, b)`), which is pure.
//   frame states      `frame_state(values…) {func, offset, mode}`: where execution continues when a check fails. In
//                     step 3 every check continues at the function's entry with its arguments (mode 'restart'); step 10
//                     adds states at bytecode offsets with the live registers (mode 'resume').
//   evals             a checked op computes the exact JavaScript result on host numbers; a remaining check that fails
//                     throws `Deopt`; otherwise it returns what the machine operation returns. So a check that a pass
//                     removed wrongly shows up as a wrong number, exactly as it would in compiled code.
//   generic ops       the speculate-nothing policy's ops (CTK-JS-002): `generic_binary {operator}` and its kin on `tagged` values,
//                     whatever their type. Their evals do what JavaScript does on host values of the number world
//                     (numbers, undefined, null, booleans) and throw `Abort` on any other value, as compiled code aborts.
//                     Conditions stay bits (`generic_compare`, `generic_to_boolean`); `bit_to_tagged` makes a boolean of
//                     one where it is used as a value. `call_tagged` calls another function's generic version.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { BINARY, COMPARE as IGN_COMPARE } from './ir.ts';

/** how a value is stored: a JavaScript value, a 32-bit integer, a double, or a condition */
export type Rep = 'tagged' | 'int32' | 'float64' | 'bit' | 'frame';

/** the representation of block parameters, which the toolkit's `arg` op has no attribute for */
export const ARG_REP = tk.attr('tjs.arg-rep', { follows: 'replace' });

export const INT32_MIN = -2147483648;
export const INT32_MAX = 2147483647;
const isInt32 = (x: number): boolean => (x | 0) === x;

/** what a check tests; the order is the order the checks run in */
export const CHECK_KINDS = ['zero', 'overflow', 'minus_zero', 'remainder', 'unsigned'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

/** the checks a checked op still makes */
export const checksOf = (v: AnyValue): CheckKind[] => ((v.attrs.checks as string) ? ((v.attrs.checks as string).split(',') as CheckKind[]) : []);

/** a frame state: where to continue when a check fails */
export interface FrameState {
  func: string;
  offset: number;
  kind: 'restart' | 'resume';
  values: unknown[];
}

/** a failed check: compiled code stops, and execution continues in the interpreter at `state` */
export class Deopt extends Error {
  declare state: FrameState;
  declare reason: CheckKind;
  constructor(state: FrameState, reason: CheckKind) {
    super(`deopt (${reason}) to ${state.func}@${state.offset}`);
    this.name = 'Deopt';
    this.state = state;
    this.reason = reason;
  }
}

/** a value outside the number world reached a generic op: compiled code aborts there (lib.ts ABORT), tjs throws this */
export class Abort extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'Abort';
  }
}

/** whether a host value is of the number world: a number, undefined, null or a boolean (what generic code holds in CTK-JS-002) */
export const isNumberWorld = (x: unknown): boolean => typeof x === 'number' || typeof x === 'boolean' || x === undefined || x === null;
const world = (xs: unknown[], what: string): void => {
  for (const x of xs) if (!isNumberWorld(x)) throw new Abort(`${what}: ${typeof x} is not a number or an oddball`);
};

/** the generic unary operators, as ign's evals compute them on the number world */
export const GENERIC_UNARY: Record<string, (a: any) => unknown> = {
  inc: a => +a + 1,
  dec: a => +a - 1,
  neg: a => -a,
  bitnot: a => ~a,
  to_numeric: a => +a,
  to_number: a => +a,
};
/** the generic binary operators: ign's, but `exp` (V8's pow is not ported: CTK-JS-006) */
export const GENERIC_BINARY: Record<string, (a: any, b: any) => unknown> = Object.fromEntries(Object.entries(BINARY).filter(([k]) => k !== 'exp'));
/** the tests of ign's `is` */
export const GENERIC_IS: Record<string, (a: unknown) => boolean> = {
  null: a => a === null,
  undefined: a => a === undefined,
  nullish: a => a === null || a === undefined,
  true: a => a === true,
  false: a => a === false,
  receiver: a => (typeof a === 'object' && a !== null) || typeof a === 'function',
};

/** a machine trap: what a plain op does on input its machine instruction does not define (division by zero) */
export class Trap extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'Trap';
  }
}

interface Arith {
  arity: 1 | 2;
  /** the plain op it becomes when no check is left */
  plain: string;
  /** the checks it starts with */
  kinds: CheckKind[];
  /** what JavaScript computes, on host numbers */
  exact: (a: number, b: number) => number;
  /** what the machine computes; may throw a Trap */
  machine: (a: number, b: number) => number;
  /** whether a check fails for these operands */
  fails: Partial<Record<CheckKind, (a: number, b: number, exact: number) => boolean>>;
}

const divMachine = (a: number, b: number): number => {
  if (b === 0) throw new Trap('integer divide by zero');
  if (a === INT32_MIN && b === -1) throw new Trap('integer overflow');
  return (a / b) | 0;
};
const modMachine = (a: number, b: number): number => {
  if (b === 0) throw new Trap('integer divide by zero');
  return a % b | 0;
};

/** the checked arithmetic of int32 values, by the name of its checked op */
export const ARITH: Record<string, Arith> = {
  checked_int32_add: { arity: 2, plain: 'int32_add', kinds: ['overflow'], exact: (a, b) => a + b, machine: (a, b) => (a + b) | 0, fails: { overflow: (_a, _b, r) => !isInt32(r) } },
  checked_int32_sub: { arity: 2, plain: 'int32_sub', kinds: ['overflow'], exact: (a, b) => a - b, machine: (a, b) => (a - b) | 0, fails: { overflow: (_a, _b, r) => !isInt32(r) } },
  checked_int32_mul: {
    arity: 2,
    plain: 'int32_mul',
    kinds: ['overflow', 'minus_zero'],
    exact: (a, b) => a * b,
    machine: (a, b) => Math.imul(a, b),
    fails: { overflow: (_a, _b, r) => !isInt32(r), minus_zero: (_a, _b, r) => Object.is(r, -0) },
  },
  checked_int32_div: {
    arity: 2,
    plain: 'int32_div',
    kinds: ['zero', 'overflow', 'minus_zero', 'remainder'],
    exact: (a, b) => a / b,
    machine: divMachine,
    fails: { zero: (_a, b) => b === 0, overflow: (a, b) => a === INT32_MIN && b === -1, minus_zero: (a, b) => a === 0 && b < 0, remainder: (a, b) => b !== 0 && a % b !== 0 },
  },
  checked_int32_mod: {
    arity: 2,
    plain: 'int32_mod',
    kinds: ['zero', 'minus_zero'],
    exact: (a, b) => a % b,
    machine: modMachine,
    fails: { zero: (_a, b) => b === 0, minus_zero: (_a, _b, r) => Object.is(r, -0) },
  },
  checked_int32_neg: { arity: 1, plain: 'int32_neg', kinds: ['minus_zero', 'overflow'], exact: a => -a, machine: a => -a | 0, fails: { minus_zero: a => a === 0, overflow: a => a === INT32_MIN } },
  checked_int32_shr_logical: { arity: 2, plain: 'int32_shr_logical', kinds: ['unsigned'], exact: (a, b) => a >>> b, machine: (a, b) => (a >>> b) | 0, fails: { unsigned: (_a, _b, r) => r > INT32_MAX } },
};
/** the checked op of each plain one */
export const CHECKED_OF: Record<string, string> = Object.fromEntries(Object.entries(ARITH).map(([k, a]) => [a.plain, k]));

/** the pure int32 operations JavaScript defines on int32 operands exactly: no checks */
const BITWISE: Record<string, (a: number, b: number) => number> = {
  int32_and: (a, b) => a & b,
  int32_or: (a, b) => a | b,
  int32_xor: (a, b) => a ^ b,
  int32_shl: (a, b) => a << b,
  int32_sar: (a, b) => a >> b,
};
/** comparisons of int32 values: a bit */
export const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  int32_eq: (a, b) => a === b,
  int32_lt: (a, b) => a < b,
  int32_le: (a, b) => a <= b,
  int32_gt: (a, b) => a > b,
  int32_ge: (a, b) => a >= b,
};

const repMember = tk.fragment('tjs-rep').op({
  /** how this value is stored */
  get rep(): Rep | undefined {
    if (this.kind === 'arg') return ARG_REP.get(this as unknown as AnyValue) as Rep | undefined;
    if (this.kind === 'param') return (this.fn.meta.reps as Rep[] | undefined)?.[this.attrs.index as number];
    const r = this.spec.rep;
    return (typeof r === 'function' ? r(this) : r) as Rep | undefined;
  },
});

const ops = tk.fragment('tjs-ops').define(ir => {
  for (const [name, a] of Object.entries(ARITH)) {
    // the checked op: its operands, then the frame state
    ir.op(name, {
      args: a.arity + 1,
      attrs: { checks: 'str' },
      effect: 'deopt',
      rep: 'int32',
      format: (v: AnyValue) => `${v.kind} ${(v.args as AnyValue[]).slice(0, a.arity).map(x => x.ref).join(', ')}, checks=${v.attrs.checks}, state=${v.args[a.arity].ref}`,
      eval: (args: unknown[], { checks }: { checks: string }) => {
        const [x, y] = args as number[];
        const state = args[a.arity] as FrameState;
        const exact = a.exact(x, y);
        const left = checks ? (checks.split(',') as CheckKind[]) : [];
        for (const k of CHECK_KINDS) if (left.includes(k) && a.fails[k]!(x, y, exact)) throw new Deopt(state, k);
        return a.machine(x, y);
      },
    });
    // the plain op: what the machine computes; it traps where the machine instruction does
    ir.op(a.plain, { args: a.arity, rep: 'int32', ...(a.plain === 'int32_div' || a.plain === 'int32_mod' ? { effect: 'trap' } : {}), eval: ([x, y]: number[]) => a.machine(x, y) });
  }
  for (const [name, f] of Object.entries(BITWISE)) ir.op(name, { args: 2, rep: 'int32', eval: ([x, y]: number[]) => f(x, y) });
  for (const [name, f] of Object.entries(COMPARE)) ir.op(name, { args: 2, rep: 'bit', eval: ([x, y]: number[]) => f(x, y) });
});

/** the generic ops: tagged operands, whatever their type (the speculate-nothing policy, CTK-JS-002) */
const generic = tk.fragment('tjs-generic').define(ir => {
  const fmt = (v: AnyValue, attr: string) => `${v.kind} ${v.attrs[attr]} ${(v.args as AnyValue[]).map(x => x.ref).join(', ')}`;
  ir.op('tagged_constant', { attrs: { value: 'num' }, rep: 'tagged', eval: (_: unknown, { value }: { value: number }) => value });
  ir.op('oddball_constant', { attrs: { which: 'str' }, rep: 'tagged', eval: (_: unknown, { which }: { which: string }) => ({ undefined: undefined, null: null, true: true, false: false })[which] });
  ir.op('generic_binary', {
    args: 2,
    attrs: { operator: 'str' },
    effect: 'call',
    rep: 'tagged',
    format: (v: AnyValue) => fmt(v, 'operator'),
    eval: (args: unknown[], { operator: op }: { operator: string }): unknown => {
      world(args, op);
      return GENERIC_BINARY[op](args[0], args[1]);
    },
  });
  ir.op('generic_unary', {
    args: 1,
    attrs: { operator: 'str' },
    effect: 'call',
    rep: 'tagged',
    format: (v: AnyValue) => fmt(v, 'operator'),
    eval: (args: unknown[], { operator: op }: { operator: string }): unknown => {
      world(args, op);
      return GENERIC_UNARY[op](args[0]);
    },
  });
  ir.op('generic_compare', {
    args: 2,
    attrs: { operator: 'str' },
    effect: 'call',
    rep: 'bit',
    format: (v: AnyValue) => fmt(v, 'operator'),
    eval: (args: unknown[], { operator: op }: { operator: string }): unknown => {
      world(args, op);
      return IGN_COMPARE[op](args[0], args[1]);
    },
  });
  ir.op('generic_to_boolean', { args: 1, effect: 'call', rep: 'bit', eval: (args: unknown[]) => (world(args, 'ToBoolean'), !!args[0]) });
  ir.op('generic_is', { args: 1, attrs: { which: 'str' }, rep: 'bit', format: (v: AnyValue) => fmt(v, 'which'), eval: ([a]: unknown[], { which }: { which: string }) => GENERIC_IS[which](a) });
  ir.op('generic_typeof_is', {
    args: 1,
    attrs: { literal: 'str' },
    effect: 'call',
    rep: 'bit',
    format: (v: AnyValue) => fmt(v, 'literal'),
    eval: (args: unknown[], { literal }: { literal: string }) => (world(args, 'typeof'), typeof args[0] === literal),
  });
  ir.op('bit_to_tagged', { args: 1, rep: 'tagged', eval: ([c]: unknown[]) => !!c });
  // a call of another function's generic version, known when compiling: (closure, receiver, its declared parameters)
  ir.op('call_tagged', { args: '*', attrs: { target: 'str' }, effect: 'call', rep: 'tagged', eval: (args: unknown[], { target }: { target: string }, ctx: TjsContext) => ctx.call(target, args) });
});

/** a whole program's ops (CTK-JS-003 design-doc/01 §5.10): strings, contexts, closures, calls of any value, the runtime's
 * builtins, exceptions. They have no evals: a whole program runs compiled, and its reference is node's output. */
const notEvaluable = (): never => {
  throw new Error('a whole program\'s tjs has no evals: run it compiled');
};
const whole = tk.fragment('tjs-whole').define(ir => {
  const show = (v: AnyValue) => (v.args as AnyValue[]).map(x => x.ref).join(', ');
  ir.op('string_constant', { attrs: { value: 'str' }, rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `string_constant ${JSON.stringify(v.attrs.value)}` });
  ir.op('array_recipe', { attrs: { elements: 'any' }, rep: 'tagged', eval: notEvaluable });
  // One cache cell and its strings per syntactic site, shared by cloned code.
  ir.op('template_site', { attrs: { site: 'str', raw: 'any', cooked: 'any' }, rep: 'tagged', eval: notEvaluable });
  // argument i of a uniform call (argc, argv): undefined past argc
  ir.op('argument', { args: 2, attrs: { index: 'int' }, effect: 'read', rep: 'tagged', eval: notEvaluable });
  // a call of an rtq builtin whose result is tagged: the `exception` root when it threw
  ir.op('runtime_call', { args: '*', attrs: { builtin: 'str' }, effect: 'call', rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `runtime_call ${v.attrs.builtin} ${show(v)}` });
  // a call of any value: (callee, receiver, arguments…), through CallFunction and the function table
  ir.op('call_js', { args: '*', effect: 'call', rep: 'tagged', eval: notEvaluable });
  // A field proof is tagged descriptor details on a guarded hit, the hole on a miss.
  // (method, function, object, key, position, optional original snapshot)
  ir.op('iteration_guard', { args: '*', effect: 'read', rep: 'tagged', eval: notEvaluable });
  // (method, function, object, key, proof). Only object and key are JS arguments.
  ir.op('guarded_own_call', { args: 5, effect: 'call', rep: 'tagged', eval: notEvaluable });
  // (object, key, proof, optional bailout state). A terminal miss cannot return.
  ir.op('iteration_load', { args: '*', attrs: { bail: 'int' }, effect: 'call', rep: 'tagged', eval: notEvaluable });
  // (destination, key, evaluated source value). A missed assignment may execute a setter.
  ir.op('construction_store', { args: 3, attrs: { entries: 'int' }, effect: 'call', rep: 'tagged', eval: notEvaluable });
  // new: (constructor, new.target, arguments…)
  ir.op('construct_js', { args: '*', effect: 'call', rep: 'tagged', eval: notEvaluable });
  ir.op('create_closure', { args: 1, attrs: { target: 'str' }, effect: 'write', rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `create_closure ${v.attrs.target} ${show(v)}` });
  // exceptions: raise makes a value pending (a jump to the handler follows); take_exception, a handler's first op,
  // takes it; throw leaves the function with it; catch_branch ends a block whose throwing ops go to edge 0 when they
  // throw, and continues on edge 1
  ir.op('raise', { args: 1, effect: 'write', result: false, eval: notEvaluable });
  ir.op('take_exception', { effect: 'write', rep: 'tagged', eval: notEvaluable });
  ir.op('throw', { args: '*', terminator: true, control: notEvaluable });
  ir.op('catch_branch', { args: '*', terminator: true, control: notEvaluable });
  // the generic region from a bailout state on, always: a construction the profile's targets did not take, made
  // generically, goes on there (CTK-JS-017 D6); no edge in tjs (the resume block stays outside the speculative region)
  ir.op('deopt', { args: 1, terminator: true, control: notEvaluable, format: (v: AnyValue) => `deopt ${(v.args as AnyValue[])[0].ref}` });
  // property access with inline caches (CTK-JS-007 design-doc/01 §5): `entries` entries of the program's feedback
  // vector, of the kinds `kinds` (ic/context.ts IC_KINDS); `length` (a load of `length`): the inline tests of a string's and
  // an array's length before the entries ('any', 'string', 'array'; '' none). A miss calls the runtime's miss handler
  const ic = (v: AnyValue) => `${v.attrs.inline}/${v.attrs.entries}x${v.attrs.kinds}${v.attrs.length ? ` ${v.attrs.length}` : ''}`;
  // In the speculative region (CTK-JS-018 §4.6) these ops take a bailout state as their last argument (`bail` 1): a slow
  // path that could run JavaScript bails out there instead (a miss of a keyed access or a global load, a callee that is
  // not the built-in), so that maps.ts keeps its facts across them. A named access R1 splits (`plan`, access.ts) takes
  // one too, for its map check
  ir.op('named_load', { args: '*', attrs: { key: 'str', entries: 'int', inline: 'int', kinds: 'int', length: 'str', plan: 'str?', bail: 'int?' }, effect: 'call', rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `named_load ${show(v)}.${v.attrs.key} [${ic(v)}]${v.attrs.plan ? ' plan' : ''}${v.attrs.bail ? ' bail' : ''}` });
  // a store (`define`: an object literal's definition, which consults no prototype)
  ir.op('named_store', { args: '*', attrs: { key: 'str', entries: 'int', inline: 'int', kinds: 'int', define: 'int', plan: 'str?' }, effect: 'call', result: false, eval: notEvaluable, format: (v: AnyValue) => `named_store${v.attrs.define ? ' define' : ''} ${show(v)}.${v.attrs.key} [${ic(v)}]${v.attrs.plan ? ' plan' : ''}` });
  // a global variable's value (`inside_typeof`: undefined for a missing one), through one entry
  ir.op('global_load', { args: '*', attrs: { key: 'str', inside_typeof: 'int', bail: 'int?' }, effect: 'call', rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `global_load ${v.attrs.key}${v.attrs.inside_typeof ? ' inside_typeof' : ''}${v.attrs.bail ? ` bail ${show(v)}` : ''}` });
  // an element of an object with fast elements by an index (a tagged key, or an int32): inline, no entries.
  // `doubles` (a load): double elements inline; 0 at a `bail` site whose profile saw none (CTK-JS-021)
  ir.op('keyed_load', { args: '*', attrs: { doubles: 'int', bail: 'int?' }, effect: 'call', rep: 'tagged', eval: notEvaluable });
  ir.op('keyed_store', { args: '*', attrs: { bail: 'int?' }, effect: 'call', result: false, eval: notEvaluable });
  // `s.charCodeAt(i)` (callee, receiver, index: tagged or int32): inline for the built-in on a flat string, else the call
  ir.op('char_code_at', { args: '*', attrs: { bail: 'int?' }, effect: 'call', rep: 'tagged', eval: notEvaluable });
  // a known built-in's call (callee, receiver, its arguments: tagged, or Math.sqrt's float64): the built-in's work,
  // `work`, directly when the callee is it, else the call (CTK-JS-015 design-doc/01 §5, known.ts)
  ir.op('known_call', { args: '*', attrs: { work: 'str', bail: 'int?' }, effect: 'call', rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `known_call ${v.attrs.work} ${show(v)}` });
  // a + b at a site whose profile saw strings alone added: an inline cons string for two one-byte strings, else
  // StringAdd or GenericAdd (CTK-JS-015 design-doc/01 §6.2)
  ir.op('string_add', { args: '*', attrs: { bail: 'int?' }, effect: 'call', rep: 'tagged', eval: notEvaluable });
  // ---- R1 (CTK-JS-018 §4.4): split property accesses. `paths` are profile map ids, each a map cell of the function
  // (compileWhole) whose claim (fn.meta.claims, access.ts) the receiver's map satisfies
  // o is not a Smi and its map is one of the cells' (and the epoch theirs, when the claim needs it), or the cold fill
  // validates it into one; else a bailout to the state
  // R2c (CTK-JS-018 §5.2): a loop header's state at its entry, for checks hoisted out of the loop (maps.ts erases it)
  ir.op('loop_entry', { args: 1, effect: 'deopt', result: false, eval: notEvaluable, format: (v: AnyValue) => `loop_entry ${show(v)}` });
  // The checked value and a literal are both canonical, so tagged identity decides equality.
  ir.op('check_internalized_string', { args: 2, effect: 'deopt', rep: 'tagged', eval: notEvaluable });
  // Normal successors for canonical identity tests and the original content comparisons.
  ir.op('branch_internalized', { args: 1, terminator: true, control: notEvaluable });
  ir.op('string_identity', { args: 2, rep: 'bit', eval: notEvaluable });
  ir.op('check_maps', { args: 2, attrs: { paths: 'str' }, effect: 'deopt', result: false, eval: notEvaluable, format: (v: AnyValue) => `check_maps ${show(v)} {${v.attrs.paths}}` });
  // as check_maps, the edge of the group of paths that matched: groups separated by ';', one edge each, then `else`
  ir.op('map_dispatch', { args: 1, attrs: { paths: 'str' }, terminator: true, control: notEvaluable, format: (v: AnyValue) => `map_dispatch ${(v.own as AnyValue[]).map(x => x.ref).join(', ')} {${v.attrs.paths}}` });
  // the word at a constant offset of o (`space` object) or of its properties store (`properties`); a Double field's
  // value as a double (a Smi converted, else its box's)
  ir.op('load_field', {
    args: 1,
    attrs: { key: 'str', space: 'str', offset: 'int', double: 'int' },
    effect: 'read',
    rep: (v: AnyValue) => (v.attrs.double ? 'float64' : 'tagged'),
    eval: notEvaluable,
    format: (v: AnyValue) => `load_field ${show(v)}.${v.attrs.key} @${v.attrs.space === 'properties' ? 'p' : ''}${v.attrs.offset}${v.attrs.double ? ' double' : ''}`,
  });
  // o.key = v at a constant place (o, v, state): a Tagged field's word and the barrier; a Double field takes a number
  // (into its box, a Smi over a Smi, a new box), anything else bails out
  ir.op('store_field', { args: 3, attrs: { key: 'str', space: 'str', offset: 'int', double: 'int' }, effect: 'write', result: false, eval: notEvaluable, format: (v: AnyValue) => `store_field ${show(v)} .${v.attrs.key} @${v.attrs.space === 'properties' ? 'p' : ''}${v.attrs.offset}${v.attrs.double ? ' double' : ''}` });
  // the addition of an in-object field (o, v, state): the cell's target map, then the field (a Double field's box first)
  ir.op('store_transition', { args: 3, attrs: { key: 'str', path: 'str', offset: 'int', double: 'int' }, effect: 'write', result: false, eval: notEvaluable, format: (v: AnyValue) => `store_transition ${show(v)} .${v.attrs.key} {${v.attrs.path}} @${v.attrs.offset}${v.attrs.double ? ' double' : ''}` });
  // the prototype constant a cell holds for key (a closure of the function `function`)
  ir.op('cell_constant', { attrs: { path: 'str', key: 'str', function: 'str' }, effect: 'read', rep: 'tagged', eval: notEvaluable, format: (v: AnyValue) => `cell_constant {${v.attrs.path}}.${v.attrs.key} = ${v.attrs.function}` });
  // `{}` of the `{}` map (a literal of at most four properties), allocated inline (CTK-JS-007)
  ir.op('empty_object', { args: 0, effect: 'call', rep: 'tagged', eval: notEvaluable });
});

/** JavaScript's % on doubles: C's fmod (the sign of the dividend) */
const fmod = (a: number, b: number): number => a % b;
/** ToInt32 */
const toInt32 = (x: number): number => x | 0;

/** the unboxed ops (CTK-JS-013 design-doc/01 §3.3): doubles in `float64`, conditions in `bit`, and the conversions
 * between them and tagged values. Only the static number types (numbers.ts) choose them: an op here is never a guess,
 * so none of them checks or bails out. Their evals compute on host numbers; `to_float64` and the boxes are whole-program
 * ops (they reach the heap) and have no evals */
const unboxed = tk.fragment('tjs-unboxed').define(ir => {
  const F64: Record<string, (a: number, b: number) => number> = {
    float64_add: (a, b) => a + b,
    float64_sub: (a, b) => a - b,
    float64_mul: (a, b) => a * b,
    float64_div: (a, b) => a / b,
  };
  for (const [name, f] of Object.entries(F64)) ir.op(name, { args: 2, rep: 'float64', eval: ([x, y]: number[]) => f(x, y) });
  // fmod: a call of the runtime's Float64Mod (machine values, no allocation)
  ir.op('float64_mod', { args: 2, rep: 'float64', eval: ([x, y]: number[]) => fmod(x, y) });
  ir.op('float64_neg', { args: 1, rep: 'float64', eval: ([x]: number[]) => -x });
  const F64_COMPARE: Record<string, (a: number, b: number) => boolean> = {
    float64_eq: (a, b) => a === b,
    float64_lt: (a, b) => a < b,
    float64_le: (a, b) => a <= b,
    float64_gt: (a, b) => a > b,
    float64_ge: (a, b) => a >= b,
  };
  for (const [name, f] of Object.entries(F64_COMPARE)) ir.op(name, { args: 2, rep: 'bit', eval: ([x, y]: number[]) => f(x, y) });
  ir.op('float64_constant', { attrs: { value: 'num' }, rep: 'float64', eval: (_: unknown, { value }: { value: number }) => value });
  ir.op('bit_constant', { attrs: { value: 'int' }, rep: 'bit', eval: (_: unknown, { value }: { value: number }) => value !== 0 });
  // ToBoolean of a double: not 0, -0 or NaN
  ir.op('float64_to_bit', { args: 1, rep: 'bit', eval: ([x]: number[]) => !!x });
  ir.op('int32_to_float64', { args: 1, rep: 'float64', eval: ([x]: number[]) => x });
  // >>>'s result: the int32's bits as a uint32
  ir.op('uint32_to_float64', { args: 1, rep: 'float64', eval: ([x]: number[]) => x >>> 0 });
  // ToInt32: truncated, modulo 2^32; 0 for NaN and the infinities
  ir.op('float64_to_int32', { args: 1, rep: 'int32', eval: ([x]: number[]) => toInt32(x) });
  // boxes: a Smi (every int32 is one with the i64 tagging), or a Number (a Smi, else a new HeapNumber: it may collect)
  ir.op('int32_to_tagged', { args: 1, rep: 'tagged', eval: ([x]: number[]) => x });
  ir.op('float64_to_tagged', { args: 1, effect: 'call', rep: 'tagged', eval: ([x]: number[]) => x });
  // the double of a tagged value the types prove a Number (a Smi or a HeapNumber): no check fails
  ir.op('number_to_float64', { args: 1, rep: 'float64', eval: ([x]: unknown[]) => x as number });
  // ToNumber of any tagged value, as a double: may run JavaScript (valueOf), throw and collect
  ir.op('to_float64', { args: 1, effect: 'call', rep: 'float64', eval: ([x]: unknown[]) => (world([x], 'ToNumber'), +(x as number)) });
  // a context slot, `depth` contexts out: loads (LoadContextSlot's, inline)
  ir.op('load_context_slot', { args: 1, attrs: { depth: 'int', slot: 'int' }, effect: 'read', rep: 'tagged', eval: notEvaluable });
  // a direct call of a function this program compiles: (closure, receiver, its declared parameters), each at the
  // callee's representation; its result at the callee's (`rep`)
  // `hot`: a call a profile saw run often, which tjs inlines (CTK-JS-017 D4, inline.ts); `resume`: the resume block of
  // the bailout state after it, where the generic region of a copy of the callee inlined here returns to
  ir.op('call_direct', {
    args: '*',
    attrs: { target: 'str', rep: 'str', hot: 'int', resume: 'str?' },
    effect: 'call',
    rep: (v: AnyValue) => v.attrs.rep as Rep,
    eval: notEvaluable,
    format: (v: AnyValue) => `call_direct ${v.attrs.target} ${(v.args as AnyValue[]).map(x => x.ref).join(', ')} -> ${v.attrs.rep}${v.attrs.hot ? ' hot' : ''}`,
  });
  // `new F`'s new object, F a closure of a function of the program (CTK-JS-017 D6): allocated from F's initial map
  ir.op('new_receiver', { args: 1, effect: 'call', rep: 'tagged', eval: notEvaluable });
  // a construction's value: the constructor's result when it is an object, else the new object (result, new object)
  ir.op('construct_result', { args: 2, rep: 'tagged', eval: notEvaluable });
  // whether a value is a closure of the function `target` (any closure of it: they share its code): a call's dispatch
  // on its profiled targets (CTK-JS-017 D3)
  ir.op('closure_is', { args: 1, attrs: { target: 'str' }, rep: 'bit', eval: notEvaluable, format: (v: AnyValue) => `closure_is ${v.attrs.target} ${(v.args as AnyValue[])[0].ref}` });
});

/** the guards of speculated code (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9): a value narrowed by a profile, converted
 * where it is defined, or a bailout to the resume block its `bailout_state` names (a cold block of the same function,
 * which goes on in the function's generic region). Like the checked ops, their evals throw Deopt with the state */
const guards = tk.fragment('tjs-guards').define(ir => {
  const fail = (state: unknown, why: CheckKind): never => {
    throw new Deopt(state as FrameState, why);
  };
  ir.op('bailout_state', {
    args: '*',
    attrs: { to: 'str', site: 'str' },
    rep: 'frame',
    eval: (values: unknown[], { to }: { to: string }) => ({ func: to, offset: 0, kind: 'resume', values }) as FrameState,
    format: (v: AnyValue) => `bailout_state ${v.attrs.site} to ${v.attrs.to} (${(v.args as AnyValue[]).map(x => x.ref).join(', ')})`,
  });
  /** a tagged value to an int32: a Smi, or a HeapNumber that holds an int32 (CTK-JS-012 §8.1), else a bailout */
  ir.op('untag_int32', { args: 2, effect: 'deopt', rep: 'int32', eval: ([x, s]: unknown[]) => (typeof x === 'number' && isInt32(x) && !Object.is(x, -0) ? x : fail(s, 'overflow')) });
  /** a tagged value to a double: a Smi or a HeapNumber, else a bailout */
  ir.op('untag_float64', { args: 2, effect: 'deopt', rep: 'float64', eval: ([x, s]: unknown[]) => (typeof x === 'number' ? x : fail(s, 'overflow')) });
  /** a tagged value to a bit: true or false, else a bailout (a call's generic fallback, CTK-JS-017 D3) */
  ir.op('untag_bit', { args: 2, effect: 'deopt', rep: 'bit', eval: ([x, s]: unknown[]) => (typeof x === 'boolean' ? x : fail(s, 'overflow')) });
  /** the additions a virtual object makes by assignment (CTK-JS-017 D7): for each key of `keys`, an addition to a new
   * object of the `{}` map (args: the state) or of a constructor's initial map (args: the constructor, the state) adds a
   * plain own data property (no setter or read-only property on the prototype chain), else a bailout before the
   * allocation. Made with no keys after each allocation of the speculative region; virtual.ts fills them in or erases it */
  ir.op('addition_guard', { args: '*', attrs: { keys: 'str' }, effect: 'deopt', result: false, eval: notEvaluable, format: (v: AnyValue) => `addition_guard [${v.attrs.keys}] ${(v.args as AnyValue[]).map(x => x.ref).join(', ')}` });
  /** a double to an int32 when it is one (not -0), else a bailout */
  ir.op('checked_float64_to_int32', { args: 2, effect: 'deopt', rep: 'int32', eval: ([x, s]: unknown[]) => (isInt32(x as number) && !Object.is(x, -0) ? (x as number) : fail(s, 'overflow')) });
});

export const Tjs = tk
  .ir('tjs')
  .use(tk.frag.edges, repMember, ops, generic, whole, unboxed, guards)
  .op('int32_constant', { attrs: { value: 'i32' }, constant: true, rep: 'int32', eval: (_, { value }) => value })
  .op('bit_not', { args: 1, rep: 'bit', eval: ([b]) => !b })
  .op('int32_to_bit', { args: 1, rep: 'bit', eval: ([x]) => x !== 0 })
  .op('frame_state', {
    args: '*',
    attrs: { func: 'str', offset: 'int', mode: 'str' },
    rep: 'frame',
    eval: (values, { func, offset, mode }) => ({ func, offset, kind: mode, values }) as FrameState,
    format: (v: AnyValue) => `frame_state ${v.attrs.mode} ${v.attrs.func}@${v.attrs.offset} (${(v.args as AnyValue[]).map(x => x.ref).join(', ')})`,
  })
  .extend('arg', { format: (v: AnyValue) => `arg ${ARG_REP.get(v) ?? '?'}` })
  // a call of a function this module compiles, with int32 arguments: its result, or the Deopt of a check in it
  .op('call_int32', { args: '*', attrs: { target: 'str' }, effect: 'call', rep: 'int32', eval: (args, { target }, ctx: TjsContext) => ctx.call(target, args) });

export type TjsIR = typeof Tjs;

/** what tjs's evals need from a running program */
export interface TjsContext {
  call(target: string, args: unknown[]): unknown;
}

Tjs.ops().get('untag_int32').doc(({ value }) => {
  const state = value?.arg(1);
  return {
    summary: 'Convert a tagged value to a signed 32-bit integer or resume generic execution.',
    detail: state?.kind === 'bailout_state'
      ? `Failure at ${state.attrs.site} resumes in ${state.attrs.to} with ${state.args.length} saved values.`
      : 'The second operand records the continuation. Fractions, negative zero and values outside the int32 range cannot use this representation.',
    examples: ['b.untag_int32(tagged, state)'],
    highlights: value ? value.args.flatMap(arg => arg.id === null ? [] : [arg.id]) : [],
  };
});

Tjs.ops().get('bailout_state').doc(({ value }) => ({
  summary: 'Save the values needed to resume generic execution.',
  detail: value ? `Site ${value.attrs.site} transfers ${value.args.length} values to ${value.attrs.to}.` : undefined,
}));
Tjs.ops().get('call_direct').doc(({ value }) => ({
  summary: 'Call the typed entry of a known function.',
  detail: value ? `${value.attrs.target} is ${value.attrs.hot ? 'hot' : 'cold'} at this site. Compare the call before and after tjs.inline.` : undefined,
}));
Tjs.ops().get('call_tagged').doc(({ value }) => ({
  summary: 'Call a known function using tagged arguments.',
  detail: value ? `Inspect ${value.attrs.target} to see the body before inlining.` : undefined,
}));
Tjs.ops().get('float64_add').doc({ summary: 'Add two double-precision numbers.', detail: 'Look for f64.add in Mid. On RV32 the backend can lower this operation to the __adddf3 helper.' });
