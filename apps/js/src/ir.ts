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
// register), the receiver, and the declared parameters. A function whose bytecode reads the call's actual arguments
// (a rest parameter, the `arguments` object) has one more, last: `argv`, the arguments as the caller passed them, and
// `fn.meta.argv` is set (declaredParams says which parameters are the declared ones).
//
// Each op that V8 gives a feedback slot keeps its number in `slot` (ctx_get's and ctx_set's `slot` is a context slot,
// not a feedback slot). When the runtime has a feedback recorder (`rt.feedback`, profile.ts), these ops, the tests
// that have no slot (to_boolean, typeof, not) and the loops' back edges tell it what they see: a training run's
// profile (CTK-JS-014), which the speculation reads by function key and slot.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { LiteralValue } from './program.ts';
import { classBuilder } from './classes.ts';
import type { IgnRuntime } from './runtime.ts';

/** An error of the engine, not of the program: a program's `catch` never sees it (translate.ts, the `eh` ops). */
export class InternalError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'InternalError';
  }
}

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
  to_number: a => +a,
};

/** JavaScript's ToPropertyKey: a symbol stays a symbol, anything else becomes a string (its toString, for an object) */
const toName = (a: unknown): unknown => (typeof a === 'symbol' ? a : String(a));
const isReceiver = (a: unknown): a is object => (typeof a === 'object' && a !== null) || typeof a === 'function';

/** a function's `name` from a property key, as SetFunctionName makes it: a symbol's description in brackets */
const functionName = (key: unknown): string => (typeof key === 'symbol' ? (key.description === undefined ? '' : `[${key.description}]`) : String(key));

/** define an own data property, writable, enumerable and configurable (CreateDataPropertyOrThrow) */
function defineOwn(o: unknown, key: unknown, value: unknown): void {
  if (!Reflect.defineProperty(o as object, toName(key) as PropertyKey, { value, writable: true, enumerable: true, configurable: true })) throw new TypeError(`Cannot define property ${String(key)}, object is not extensible`);
}

// ---- literals: a fresh object or array from a boilerplate recovered from the source (source.ts), on every evaluation
/** a value V8 stores right after making the literal: an accessor that is an internal error to read, replaced by the
 * store (a data property, defineOwn). A read means the source's literal was misread (design §4.5). */
function computedSlot(where: string): PropertyDescriptor {
  const fail = (): never => {
    throw new InternalError(`${where}: read before the bytecode stored it (the literal recovered from the source does not match V8's)`);
  };
  PLACEHOLDERS.add(fail);
  return { get: fail, set: fail, enumerable: true, configurable: true };
}
/** the accessors of computedSlot: a property that holds one is a boilerplate's place for a value, not yet a property */
const PLACEHOLDERS = new WeakSet<object>();

/** a boilerplate value made a host value; nested boilerplates are copied anew (V8's deep copy) */
export function materialize(v: LiteralValue, where: string): unknown {
  switch (v.kind) {
    case 'value':
      return v.value;
    case 'object':
      return objectFrom(v.properties, v.nullProto, where);
    case 'array':
      return arrayFrom(v.elements, where);
    default:
      throw new InternalError(`${where}: a ${v.kind} is not a value`);
  }
}

export function objectFrom(properties: readonly [string, LiteralValue][], nullProto: boolean, where: string): object {
  const o = nullProto ? Object.create(null) : {};
  for (const [k, v] of properties)
    Object.defineProperty(o, k, v.kind === 'computed' ? computedSlot(`${where}, property ${k}`) : { value: materialize(v, where), writable: true, enumerable: true, configurable: true });
  return o;
}

export function arrayFrom(elements: readonly LiteralValue[], where: string): unknown[] {
  const a = new Array(elements.length);
  elements.forEach((v, i) => {
    if (v.kind === 'hole') return;
    Object.defineProperty(a, i, v.kind === 'computed' ? computedSlot(`${where}, element ${i}`) : { value: materialize(v, where), writable: true, enumerable: true, configurable: true });
  });
  return a;
}

/** a boilerplate in a line of ign's text */
export function showLiteral(v: LiteralValue): string {
  switch (v.kind) {
    case 'value':
      return typeof v.value === 'string' ? JSON.stringify(v.value) : typeof v.value === 'bigint' ? `${v.value}n` : Object.is(v.value, -0) ? '-0' : String(v.value);
    case 'hole':
      return '';
    case 'computed':
      return '_';
    case 'object':
      return `{${v.properties.map(([k, x]) => `${JSON.stringify(k)}: ${showLiteral(x)}`).join(', ')}}`;
    case 'array':
      return `[${v.elements.map(showLiteral).join(', ')}]`;
  }
}

/** the regular expression flags of V8's JSRegExp::Flags, by bit (src/regexp/regexp-flags.h), in the order `flags` prints them */
const REGEXP_FLAGS: [number, string][] = [[7, 'd'], [0, 'g'], [1, 'i'], [6, 'l'], [2, 'm'], [5, 's'], [4, 'u'], [8, 'v'], [3, 'y']];
export const regexpFlags = (bits: number): string => REGEXP_FLAGS.filter(([bit]) => bits & (1 << bit)).map(([, c]) => c).join('');

/** V8's runtime functions a bytecode may call (CallRuntime) that this runtime implements: on host values, each throws the
 * error V8's does. The others are refused by name when a function is translated. */
export const RUNTIME_FUNCTIONS: Record<string, (args: unknown[]) => unknown> = {
  ThrowIteratorResultNotAnObject: ([r]) => {
    throw new TypeError(`Iterator result ${String(r)} is not an object`);
  },
  // the test-only %HaveSameMap (CTK-JS-004 design-doc/01 §7.4): the interpreter has no maps, so it compares what decides
  // a map under §5.2's rules: the prototype, the own keys in order and their attributes, extensibility
  HaveSameMap: ([a, b]) => {
    const shape = (o: object) => [Object.getPrototypeOf(o), Object.isExtensible(o), ...Reflect.ownKeys(o).filter(k => typeof k !== 'string' || !/^(0|[1-9]\d*)$/.test(k)).flatMap(k => {
      const d = Reflect.getOwnPropertyDescriptor(o, k)!;
      return [k, 'value' in d, d.writable, d.enumerable, d.configurable];
    })];
    const [x, y] = [shape(a as object), shape(b as object)];
    return Array.isArray(a) === Array.isArray(b) && x.length === y.length && x.every((v, i) => v === y[i]);
  },
  ThrowPatternAssignmentNonCoercible: ([v]) => {
    throw new TypeError(`Cannot destructure '${String(v)}' as it is ${v === null ? 'null' : 'undefined'}.`);
  },
  // an accessor of an object literal (getter, setter, or null for none), with V8's PropertyAttributes (READ_ONLY 1,
  // DONT_ENUM 2, DONT_DELETE 4)
  DefineAccessorPropertyUnchecked: ([o, key, get, set, attrs]) => {
    // a getter or setter null is not given: an accessor defined after the other half of its pair keeps it (but not a
    // boilerplate's placeholder: the pair replaces it)
    const k = toName(key) as PropertyKey;
    const old = Object.getOwnPropertyDescriptor(o as object, k);
    const fresh = !!old?.get && PLACEHOLDERS.has(old.get);
    Object.defineProperty(o as object, k, { ...(get === null && !fresh ? {} : { get: get === null ? undefined : (get as () => unknown) }), ...(set === null && !fresh ? {} : { set: set === null ? undefined : (set as (v: unknown) => void) }), enumerable: !((attrs as number) & 2), configurable: !((attrs as number) & 4) });
    return undefined;
  },
  // InvokeIntrinsic's: `{...source}` into a literal (CopyDataProperties), and an object rest `{a, ...rest} = source`
  // (the excluded keys follow the source)
  _CopyDataProperties: ([target, source]) => {
    copyData(target as object, source, new Set());
    return target;
  },
  _CopyDataPropertiesWithExcludedPropertiesOnStack: ([source, ...excluded]) => {
    if (source === null || source === undefined) throw new TypeError(`Cannot destructure '${String(source)}' as it is ${source === null ? 'null' : 'undefined'}.`);
    const target = {};
    copyData(target, source, new Set(excluded.map(toName)));
    return target;
  },
};

/** CopyDataProperties: the own enumerable properties of `source`, strings then symbols, defined on `target` */
function copyData(target: object, source: unknown, excluded: Set<unknown>): void {
  if (source === null || source === undefined) return;
  const from = Object(source) as Record<PropertyKey, unknown>;
  for (const k of Reflect.ownKeys(from)) {
    if (excluded.has(k)) continue;
    const d = Reflect.getOwnPropertyDescriptor(from, k);
    if (d?.enumerable) defineOwn(target, k, from[k]);
  }
}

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

/** the ops of objects, conversions, iteration and the call's arguments: defined without static types (the translator
 * builds every op by name), so that the IR's type stays within what TypeScript instantiates */
const objects = tk.fragment('ign-objects').define(ir => {
  // ---- objects: literals, own properties, deletion, the tests `in` and `instanceof`
  ir.op('new_object', {
    attrs: { null_proto: 'bool?' },
    effect: 'write',
    eval: (_, attrs, rt: Rt | undefined) => {
      const { null_proto } = attrs;
      const o = null_proto ? Object.create(null) : {};
      if (!null_proto) rt?.feedback?.allocated?.(o, 'literal:0', attrs);
      return o;
    },
  });
  ir.op('object_literal', {
    attrs: { properties: 'any', null_proto: 'bool?', slot: 'int', at: 'str' },
    effect: 'write',
    eval: (_, attrs, rt: Rt | undefined) => {
      const { properties, null_proto, at } = attrs;
      const o = objectFrom(properties, !!null_proto, at);
      if (!null_proto) rt?.feedback?.allocated?.(o as object, `literal:${(properties as unknown[]).length}`, attrs);
      return o;
    },
    format: (v: any) => `object_literal ${showLiteral({ kind: 'object', properties: v.properties, nullProto: !!v.null_proto })}${v.null_proto ? ' null_proto' : ''}`,
  });
  ir.op('array_literal', {
    attrs: { elements: 'any', slot: 'int', at: 'str' },
    effect: 'write',
    eval: (_, { elements, at }) => arrayFrom(elements, at),
    format: (v: any) => `array_literal ${showLiteral({ kind: 'array', elements: v.elements })}`,
  });
  ir.op('clone_object', { args: 1, attrs: { flags: 'int', slot: 'int' }, effect: 'call', eval: ([src]) => ({ ...(src as object) }) });
  ir.op('define_own', { args: 2, attrs: { key: 'str', slot: 'int' }, effect: 'call', result: false, eval: ([o, v], { key }) => defineOwn(o, key, v) });
  ir.op('define_own_keyed', {
    args: 3,
    attrs: { set_name: 'bool?', slot: 'int' },
    effect: 'call',
    result: false,
    eval: ([o, k, v], { set_name }) => {
      if (set_name && typeof v === 'function') Object.defineProperty(v, 'name', { value: functionName(k), configurable: true });
      defineOwn(o, k, v);
    },
  });
  ir.op('delete', {
    args: 2,
    attrs: { strict: 'bool' },
    effect: 'call',
    eval: ([o, k], { strict }) => {
      if (o === null || o === undefined) throw new TypeError('Cannot convert undefined or null to object');
      // strict code: the host's own strict delete (this module is strict), which throws V8's TypeError and text
      if (strict) return delete (Object(o) as Record<PropertyKey, unknown>)[toName(k) as PropertyKey];
      return Reflect.deleteProperty(Object(o), toName(k) as PropertyKey);
    },
  });
  ir.op('has', {
    args: 2,
    attrs: { slot: 'int' },
    effect: 'call',
    eval: ([key, o]) => {
      if (!isReceiver(o)) throw new TypeError(`Cannot use 'in' operator to search for '${String(key)}' in ${String(o)}`);
      return (toName(key) as PropertyKey) in o;
    },
  });
  ir.op('instance_of', { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([o, c]) => o instanceof (c as new () => unknown) });
  ir.op('regexp', { attrs: { pattern: 'str', flags: 'str' }, effect: 'write', eval: (_, { pattern, flags }) => new RegExp(pattern, flags) });
  // ---- conversions
  ir.op('to_name', { args: 1, effect: 'call', eval: ([a]) => toName(a) });
  ir.op('to_object', {
    args: 1,
    effect: 'call',
    eval: ([a]) => {
      if (a === null || a === undefined) throw new TypeError('Cannot convert undefined or null to object');
      return Object(a);
    },
  });
  ir.op('to_string', {
    args: 1,
    effect: 'call',
    eval: ([a]) => {
      if (typeof a === 'symbol') throw new TypeError('Cannot convert a Symbol value to a string');
      return String(a);
    },
  });
  // ---- iteration: [...x], the iterator of x, and for-in (the keys of an object, then each one that is still there)
  ir.op('array_from', { args: 1, effect: 'call', eval: ([x]) => [...(x as Iterable<unknown>)] });
  ir.op('async_iterator', { args: 1, effect: 'call', eval: ([x]) => {
    const source = x as AsyncIterable<unknown> & Iterable<unknown>;
    const asyncMethod = source[Symbol.asyncIterator];
    if (asyncMethod != null) {
      const it = Reflect.apply(asyncMethod, source, []);
      if (!isReceiver(it)) throw new TypeError('Async iterator is not an object');
      return it;
    }
    // Async-from-sync unwraps promised values. A true async iterator owns
    // its result object, so the loop only awaits next() in that case.
    const it = source[Symbol.iterator]();
    if (!isReceiver(it)) throw new TypeError('Iterator is not an object');
    const next = it.next;
    const unwrap = async (item: IteratorResult<unknown>) => {
      if (!isReceiver(item)) throw new TypeError('Iterator result is not an object');
      return { done: !!item.done, value: await item.value };
    };
    return {
      next: () => unwrap(Reflect.apply(next, it, [])),
      return: () => {
        const close = it.return;
        return close == null ? { done: true } : unwrap(Reflect.apply(close, it, []));
      },
    };
  } });
  ir.op('get_iterator', {
    args: 1,
    attrs: { slot: 'int' },
    effect: 'call',
    eval: ([x]) => {
      const it = (x as { [Symbol.iterator](): unknown })[Symbol.iterator]();
      if (!isReceiver(it)) throw new TypeError('Result of the Symbol.iterator method is not an object');
      return it;
    },
  });
  ir.op('for_in_keys', {
    args: 1,
    effect: 'read',
    eval: ([o]) => {
      const keys: string[] = [];
      for (const k in o as object) keys.push(k);
      return keys;
    },
  });
  ir.op('for_in_length', { args: 1, eval: ([keys]) => (keys as string[]).length });
  ir.op('for_in_continue', { args: 2, eval: ([i, n]) => (i as number) < (n as number) });
  ir.op('for_in_next', {
    args: 3,
    effect: 'read',
    eval: ([o, i, keys]) => {
      const k = (keys as string[])[i as number];
      return k in (o as object) ? k : undefined;
    },
  });
  ir.op('for_in_step', { args: 1, eval: ([i]) => (i as number) + 1 });
  // ---- the arguments of the call, from `argv`: a rest parameter's array, the `arguments` object of strict code
  ir.op('rest_args', { args: 1, attrs: { from: 'int' }, effect: 'write', eval: ([argv], { from }) => (argv as unknown[]).slice(from) });
  ir.op('arguments_object', { args: 1, effect: 'write', eval: ([argv]) => Reflect.apply(unmappedArguments, undefined, argv as unknown[]) });
  // ---- calls with a spread last argument, construction (new.target, then the arguments), V8's runtime functions
  ir.op('call_spread', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([callee, receiver, ...args], _, rt: Rt) => rt.call(callee, receiver, spread(args)) });
  ir.op('construct', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([ctor, newTarget, ...args], _, rt: Rt) => rt.construct(ctor, args, newTarget) });
  ir.op('construct_spread', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([ctor, newTarget, ...args], _, rt: Rt) => rt.construct(ctor, spread(args), newTarget) });
  ir.op('runtime', { args: '*', attrs: { target: 'str' }, effect: 'call', eval: (args, { target }) => RUNTIME_FUNCTIONS[target](args) });
});

export const Ign = tk
  .ir('ign')
  .use(tk.frag.edges, numeric, objects)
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
  .op('template_object', { attrs: { site: 'str', raw: 'any', cooked: 'any' }, effect: 'read',
    eval: (_, a, rt: Rt) => rt.templateObject(a.site, a.raw, a.cooked) })
  .op('class_builder', { attrs: { publicMethods: 'bool' }, eval: () => classBuilder })
  .op('module_get', { attrs: { file: 'str', index: 'int' }, effect: 'read',
    eval: (_, { file, index }, rt: Rt) => rt.moduleBindings.get(file)![index]() })
  .op('global_get', { attrs: { key: 'str', slot: 'int', inside_typeof: 'bool?' }, effect: 'read', eval: (_, { key: name, inside_typeof }, rt: Rt) => rt.globalGet(name, !!inside_typeof) })
  .op('global_set', { args: 1, attrs: { key: 'str', slot: 'int', strict: 'bool?' }, effect: 'write', result: false, eval: ([v], { key: name, strict }, rt: Rt) => rt.globalSet(name, v, strict) })
  // ---- contexts: the objects that hold the variables closures share
  .op('context', { args: 1, eval: ([closure], _, rt: Rt) => rt.contextOf(closure) })
  .op('ctx_new', { args: 1, attrs: { slots: 'int', scope: 'str' }, effect: 'write', eval: ([parent], { slots }, rt: Rt) => rt.newContext(parent, slots) })
  .op('ctx_get', { args: 1, attrs: { slot: 'int', depth: 'int', immutable: 'bool?' }, effect: 'read', eval: ([c], { slot, depth }, rt: Rt) => rt.contextGet(c, depth, slot) })
  .op('ctx_set', { args: 2, attrs: { slot: 'int', depth: 'int' }, effect: 'write', result: false, eval: ([c, v], { slot, depth }, rt: Rt) => rt.contextSet(c, depth, slot, v) })
  .op('closure', { args: 1, attrs: { target: 'str', cell: 'int', flags: 'int' }, effect: 'write', eval: ([c], { target: fn }, rt: Rt) => rt.newClosure(fn, c) })
  // ---- objects
  .op('new_array', { attrs: { slot: 'int' }, effect: 'write', eval: () => [] })
  .op('get_named', { args: 1, attrs: { key: 'str', slot: 'int' }, effect: 'call', eval: ([o], { key: name }) => (o as any)[name] })
  .op('set_named', { args: 2, attrs: { key: 'str', slot: 'int', strict: 'bool?' }, effect: 'call', result: false, eval: ([o, v], { key: name, strict }, rt: Rt) => rt.set(o, name, v, strict) })
  .op('get_keyed', { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([o, k]) => (o as any)[k as any] })
  .op('set_keyed', { args: 3, attrs: { slot: 'int', strict: 'bool?' }, effect: 'call', result: false, eval: ([o, k, v], { strict }, rt: Rt) => rt.set(o, k, v, strict) })
  // ---- calls: (callee, receiver, arguments…)
  .op('call', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([callee, receiver, ...args], _, rt: Rt) => rt.call(callee, receiver, args) })
  // ---- leaving a function by an exception
  .op('throw', { args: '*', terminator: true, control: ([v]) => {
    throw v;
  } })
  // ---- exceptions inside a try (design §5): an op marked `eh` catches what it throws into the runtime's pending
  // exception; catch_branch then goes to the handler (edge 0) when one is pending, else on (edge 1); the handler's
  // first op takes it. `raise` is a throw inside a try: the exception becomes pending, and a jump goes to the handler.
  // swap_message is V8's SetPendingMessage: the pending message (opaque here) swapped with a value.
  .op('catch_branch', { args: '*', terminator: true, control: (_, __, rt: Rt) => (rt.hasPending() ? 0 : 1) })
  // The frame is private to a single invocation. Slot zero holds the lexical
  // context, followed by this, arguments and the allocated prefix of locals.
  .op('frame_site', { args: 1, effect: 'read', eval: ([f]) => (f as Frame).site })
  .op('frame_get', { args: 1, attrs: { index: 'int' }, effect: 'read', eval: ([f], a) => (f as Frame).slots[a.index] })
  .op('frame_save', {
    args: '*', attrs: { site: 'int', offset: 'int', purpose: 'str' }, effect: 'write', result: false,
    eval: ([f, ...slots], a) => { Object.assign(f as Frame, a, { slots, waiting: true }); },
  })
  .op('frame_resume', { args: 1, effect: 'call', eval: ([f]) => {
    const { mode, value, purpose } = f as Frame;
    if (mode === 'throw') throw value;
    return purpose === 'await' ? value : { returning: mode === 'return', value };
  } })
  .op('caught', { effect: 'write', eval: (_, __, rt: Rt) => rt.takePending() })
  .op('raise', { args: 1, effect: 'write', result: false, eval: ([v], _, rt: Rt) => rt.raise(v) })
  .op('swap_message', { args: 1, effect: 'write', eval: ([v], _, rt: Rt) => rt.swapMessage(v) });

export interface Frame {
  slots: unknown[];
  site: number;
  offset: number;
  purpose: string;
  waiting: boolean;
  mode: 'next' | 'throw' | 'return';
  value: unknown;
}
export type IgnIR = typeof Ign;

/**
 * What the interpreter tells a feedback recorder (profile.ts) when the runtime has one (`rt.feedback`). `before` is
 * called with an op's arguments before it runs, and gives a handle that `after` receives with its result when it
 * returns (not when it throws). Both are keyed by the value's own `attrs` object, which the toolkit's interpreter
 * passes to every eval and which no other value shares. `backEdge` is called for every `jump` an interpreted function
 * takes; the recorder counts those that are V8's JumpLoop.
 */
export interface FeedbackRecorder {
  before(op: string, attrs: object, args: readonly unknown[]): unknown;
  after(handle: unknown, result: unknown): void;
  backEdge(jump: object): void;
  /** an object made by `new_object` or `object_literal` (`literal:<n>`, n its properties) or by `new F` of a function of
   * the program (`new:<its name>`, told by the runtime at the constructor's entry): how it was made (CTK-JS-018 §4.2) */
  allocated?(o: object, how: string, site?: object): void;
}

/** the ops that tell a feedback recorder what they see: every op with a feedback slot, and the tests without one */
export const FEEDBACK_OPS: ReadonlySet<string> = new Set([
  ...Ign.ops().filter(op => 'slot' in op.attrs && op.name !== 'ctx_get' && op.name !== 'ctx_set').map(op => op.name),
  'to_boolean',
  'typeof',
  'not',
]);
for (const n of FEEDBACK_OPS) {
  const f = Ign.ops().get(n).spec.eval!;
  Ign.extend(n as any, {
    eval: (args: unknown[], attrs: any, rt: Rt | undefined) => {
      const fb = rt?.feedback;
      if (!fb) return f(args, attrs, rt);
      const h = fb.before(n, attrs, args);
      const r = f(args, attrs, rt);
      fb.after(h, r);
      return r;
    },
  });
}
{
  const jump = Ign.ops().get('jump').spec.control!;
  Ign.extend('jump', {
    control: (args: unknown[], targets: unknown, rt: Rt | undefined, v: object) => {
      rt?.feedback?.backEdge(v);
      return (jump as (...a: unknown[]) => unknown)(args, targets, rt, v);
    },
  } as never);
}

// ops with an effect that cannot throw: inside a try, they need no catch_branch after them
Ign.extend(['ctx_new', 'ctx_get', 'ctx_set', 'closure', 'new_array', 'new_object', 'object_literal', 'array_literal', 'regexp', 'rest_args', 'arguments_object', 'frame_site', 'frame_get', 'frame_save', 'caught', 'raise', 'swap_message'] as any, { throws: false });

/** the ops that can throw: every op with an effect but those marked `throws: false`. Each has the optional attribute
 * `eh`: inside a try, its eval catches a JavaScript exception into the runtime's pending exception (rt.pend) and gives
 * undefined; the engine's own errors pass through (rt.pend rethrows them). */
export const THROWING: ReadonlySet<string> = new Set(
  Ign.ops().filter(op => {
    return !!op.spec.effect && !op.terminator && (op.spec as { throws?: boolean }).throws !== false;
  }).map(op => op.name),
);
for (const n of THROWING) {
  const op = Ign.ops().get(n);
  const f = op.spec.eval!;
  Ign.extend(n as any, {
    attrs: { ...op.attrs, eh: 'bool?' },
    eval: (args: unknown[], attrs: any, rt: Rt) => {
      if (!attrs.eh) return f(args, attrs, rt);
      try {
        return f(args, attrs, rt);
      } catch (e) {
        rt.pend(e);
        return undefined;
      }
    },
  });
}

/** an argument list whose last element is spread: the elements before it, then what iterating the last one gives */
const spread = (args: unknown[]): unknown[] => [...args.slice(0, -1), ...(args[args.length - 1] as Iterable<unknown>)];

/** an unmapped arguments object: the host's own (this module is strict code, so its `arguments` objects are unmapped) */
function unmappedArguments(): IArguments {
  return arguments;
}

/** the parameters of an IR function that are the declared parameters of its bytecode: after the closure and the
 * receiver, and before `argv` when it has one */
export const declaredParams = <T>(fn: { params: readonly T[]; meta: Record<string, unknown> }): T[] => fn.params.slice(2, fn.params.length - Number(!!fn.meta.argv) - Number(!!fn.meta.resumeKind));
