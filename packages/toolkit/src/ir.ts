// ir.ts — the core: an IR is a set of ops; values are instances of ops; functions hold blocks of values (or, for an IR
// without blocks, a free expression graph); modules hold functions. Everything a pass does goes through five
// mutations (create, replace, erase, move, set an argument), and each one records who did it: that record is the
// provenance. Analyses are cached per function revision and refuse to be read once the function has changed.
//
// The types (types.ts) describe from the outside what this code builds at run time: an IR's type is its shape, grown
// by .op(…) and .use(…), and its builders and values are typed from it. Inside, the code works on untyped prototypes.

import { Documented } from './docs.ts';
import { TkError, strict, checks, didYouMean, describe, memberNames, PROBES, print } from './diag.ts';
import { currentBy, withBy } from './context.ts';
import type {
  AnalysisLike,
  Applicable,
  AttrDecl,
  AttrsOf,
  BaseShape,
  BuilderOf,
  Edge,
  FragShape,
  OpDef,
  OpNames,
  OpSpec,
  NoReservedAttrs,
  ResultOf,
  Shape,
  Trace,
  TraceRow,
  Val,
  ValOf,
  WithFragments,
  WithMembers,
  WithOp,
} from './types.ts';

/** Attribute types: a name and a predicate. */
export const ATTR_TYPES: Record<string, (v: unknown) => boolean> = {
  i32: v => Number.isInteger(v) && (v as number) >= -0x80000000 && (v as number) <= 0xffffffff,
  i12: v => Number.isInteger(v) && (v as number) >= -2048 && (v as number) < 2048,
  i8: v => Number.isInteger(v) && (v as number) >= -128 && (v as number) < 128,
  u8: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 256,
  u5: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 32,
  u16: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 65536,
  int: v => Number.isInteger(v),
  num: v => typeof v === 'number',
  str: v => typeof v === 'string',
  bool: v => typeof v === 'boolean',
  any: () => true,
};

const baseType = (t: string): string => (t.endsWith('?') ? t.slice(0, -1) : t);
const typeOk = (t: string, v: unknown): boolean => (v === undefined ? t.endsWith('?') : ATTR_TYPES[baseType(t)](v));

/** A side table (tk.attr). */
export interface SideTable<T = any> {
  readonly name: string;
  set(v: object, x: T): SideTable<T>;
  get(v: object): T | undefined;
  has(v: object): boolean;
  delete(v: object): boolean;
}
/** Side tables (tk.attr) whose entries follow a value to its replacement, and all side tables (copied by clones and,
 * for blocks, by lowerings). */
export const FOLLOWING: Set<SideTable> = new Set();
export const ALL_ATTRS: Set<SideTable> = new Set();

const RESERVED = new Set([
  'id',
  'op',
  'args',
  'attrs',
  'uses',
  'block',
  'fn',
  'targets',
  'incomingBlocks',
  'edgeArgc',
  'name',
  'loc',
  'params',
]);
/** a deep copy of plain data (arrays, plain objects, primitives): structuredClone is missing in QuickJS */
const copyData = (x: any): any =>
  Array.isArray(x)
    ? x.map(copyData)
    : x !== null && typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, copyData(v)]))
      : x;
const isPlain = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
const fmt = (x: unknown): string => (typeof x === 'string' ? JSON.stringify(x) : String(x));

/** who did what to a value */
interface HistoryEntry {
  by: string;
  what: string;
}
/** a source position (b.loc) */
export interface Loc {
  where: string;
  text: string;
}
/** an entry of a module's log */
export interface LogEvent {
  fn: string;
  by: string;
  what: string;
  value?: Value<any>;
}

// ------------------------------------------------------------------ fragments
/**
 * A fragment adds members to values (`op`), to builders (`builder`), or ops and setup to an IR (`define`). Its type F
 * says what it adds, so an IR that uses it gets those ops and members in its own type.
 */
export class Fragment<F extends FragShape = { ops: {}; value: {}; builder: {} }> extends Documented {
  /** the type of what the fragment adds (no run-time value) */
  declare readonly _shape: F;
  declare name: string;
  declare _op: PropertyDescriptorMap;
  declare _builder: PropertyDescriptorMap;
  declare _setup: ((ir: IR<any>) => void)[];
  constructor(name: string) {
    super();
    this.name = name;
    this._op = {};
    this._builder = {};
    this._setup = [];
    return strict(this, t => `fragment ${t.name}`);
  }
  /** members (methods, getters, fields) of every value the fragment is applied to; `this` is the value */
  op<M extends object>(
    members: M & ThisType<Value<any> & { [member: string]: any } & M>,
  ): Fragment<{ ops: F['ops']; value: F['value'] & M; builder: F['builder'] }> {
    Object.assign(this._op, Object.getOwnPropertyDescriptors(members));
    return this as any;
  }
  /** members of the IR's builders; `this` is the builder */
  builder<M extends object>(
    members: M & ThisType<Builder<any> & { [member: string]: any } & M>,
  ): Fragment<{ ops: F['ops']; value: F['value']; builder: F['builder'] & M }> {
    Object.assign(this._builder, Object.getOwnPropertyDescriptors(members));
    return this as any;
  }
  /**
   * setup run once on the IR that uses the fragment, e.g. to define ops. The ops it defines are not visible to the
   * types: name them with the type argument, define<{ phi: { args: '*'; attrs: {} } }>(ir => …).
   */
  define<D extends { readonly [name: string]: OpDef } = {}>(
    f: (ir: IR<any>) => void,
  ): Fragment<{ ops: F['ops'] & D; value: F['value']; builder: F['builder'] }> {
    this._setup.push(f);
    return this as any;
  }
  _install(ir: IR<any>): void {
    if (ir.fragments.includes(this)) return;
    ir.fragments.push(this);
    for (const f of this._setup) f(ir);
    Object.defineProperties(ir.valueProto, this._op);
    Object.defineProperties(ir.builderProto, this._builder);
  }
  _installOn(op: Op): void {
    Object.defineProperties(op.proto, this._op);
  }
}

// ------------------------------------------------------------------ IR and ops
/** An op of an IR: its name and its spec. */
export class Op extends Documented {
  declare ir: IR<any>;
  declare name: string;
  declare spec: OpSpec;
  declare proto: any;
  constructor(ir: IR<any>, name: string, spec: OpSpec) {
    super();
    this.ir = ir;
    this.name = name;
    this.spec = { ...spec };
    this.proto = Object.create(ir.valueProto);
    for (const a of Object.keys(spec.attrs ?? {}))
      Object.defineProperty(this.proto, a, {
        get() {
          return this.attrs[a];
        },
        configurable: true,
      });
  }
  /** Completion reads the declared arity and attributes, never the documentation lambda. */
  signature() {
    return { name: this.name, args: this.args, attrs: this.attrNames, rep: typeof this.spec.rep === 'string' ? this.spec.rep : undefined };
  }
  get args(): number | '*' {
    return this.spec.args ?? 0;
  }
  get attrs(): AttrDecl {
    return this.spec.attrs ?? {};
  }
  get attrNames(): string[] {
    return Object.keys(this.attrs);
  }
  get terminator(): boolean {
    return !!this.spec.terminator;
  }
  /** does a value of this op (with these attrs) define a result? (spec.result: a boolean or a function of the attrs) */
  hasResult(attrs: any): boolean {
    const r = this.spec.result;
    if (r === undefined) return !this.spec.terminator;
    return typeof r === 'function' ? !!r(attrs) : !!r;
  }
}

/**
 * An IR: a set of ops. Its type S (a Shape) grows with each .op(…) and .use(…), so keep the result of the chain:
 * const Mini = tk.ir('mini').use(tk.frag.cfg).op('const', { attrs: { value: 'i32' } });
 */
export class IR<S extends Shape = BaseShape> extends Documented {
  declare name: string;
  declare ops: Map<string, Op>;
  declare fragments: Fragment<any>[];
  declare valueProto: any;
  declare opsProto: any;
  declare builderProto: any;
  declare hasBlocks: boolean;
  declare machine: { asm: Record<string, string | string[]> } | null;
  declare constOp: Op | null;
  constructor(name: string) {
    super();
    this.name = name;
    this.ops = new Map();
    this.fragments = [];
    this.valueProto = Object.create(Value.prototype);
    // a builder's methods: Builder's, then one per op (opsProto), then the fragments' (builderProto), each layer
    // hiding the one below, so a fragment's jump(edge) wins over the op jump, and an op cannot hide at(), id(), …
    this.opsProto = Object.create(Builder.prototype);
    this.builderProto = Object.create(this.opsProto);
    this.hasBlocks = false;
    this.machine = null;
    this.constOp = null;
    // everything refers to the IR through its proxy (ops, values, fragments): define the built-in param op through it
    const self = strict(this, t => `IR ${t.name}`);
    self._defineOp('param', { attrs: { index: 'int' } });
    return self;
  }
  /** define an op: { args: count | '*', attrs: { name: type }, eval(args, attrs, ctx), effect, terminator, … } */
  op<const N extends string, const A extends AttrDecl = {}, const C extends number | '*' = 0>(
    name: N,
    spec: OpSpec<A, C> & { attrs?: NoReservedAttrs<A> } = {},
  ): IR<WithOp<S, N, { args: C; attrs: A }>> {
    if (typeof name !== 'string' || !/^[A-Za-z_][\w.]*$/.test(name))
      throw new TypeError(`op name ${describe(name)} is not an identifier`);
    if (this.ops.has(name)) throw new TypeError(`${this.name} already has op '${name}': use .extend('${name}', { … })`);
    this._defineOp(name, spec as OpSpec);
    return this as any;
  }
  _defineOp(name: string, spec: OpSpec): void {
    const args = spec.args ?? 0;
    if (args !== '*' && !(Number.isInteger(args) && args >= 0))
      throw new TypeError(`op ${name}: args is a count or '*', got ${describe(args)}`);
    for (const [a, t] of Object.entries(spec.attrs ?? {})) {
      if (typeof t !== 'string' || !ATTR_TYPES[baseType(t)])
        throw new TypeError(
          `op ${name}: attr '${a}' has unknown type '${t}'${didYouMean(t, Object.keys(ATTR_TYPES))} ` +
            `(types: ${Object.keys(ATTR_TYPES).join(', ')})`,
        );
      if (a in Value.prototype || RESERVED.has(a))
        throw new TypeError(`op ${name}: attr '${a}' would hide the value member '${a}'`);
    }
    if (spec.eval !== undefined && typeof spec.eval !== 'function')
      throw new TypeError(`op ${name}: eval is a function (args, attrs, ctx) => value, got ${describe(spec.eval)}`);
    const op = new Op(this, name, spec);
    this.ops.set(name, op);
    if (name !== 'param' && !(name in Builder.prototype))
      this.opsProto[name] = function (this: Builder<any>, ...a: unknown[]) {
        return this._make(op, a);
      };
    if (!this.constOp && (spec.constant || name === 'const') && args === 0 && op.attrNames.length === 1)
      this.constOp = op;
  }
  complete(prefix = '') {
    return this.opNames.filter(name => name.startsWith(prefix)).map(name => this.opNamed(name).signature());
  }
  get opNames(): string[] {
    return [...this.ops.keys()].filter(n => n !== 'param');
  }
  opNamed(name: string): Op {
    const op = this.ops.get(name);
    if (!op)
      throw new TypeError(
        `${this.name} has no op '${name}'${didYouMean(name, this.opNames)} (ops: ${this.opNames.join(', ')})`,
      );
    return op;
  }
  /** apply fragments to every op of the IR */
  use<const Fs extends readonly Fragment<any>[]>(...frags: Fs): IR<WithFragments<S, Fs>> {
    for (const f of frags) {
      if (!(f instanceof Fragment))
        throw new TypeError(`use(…) takes fragments (tk.fragment(…), tk.frag.*), got ${describe(f)}`);
      f._install(this);
    }
    return this as any;
  }
  /** add to some ops: a fragment (members, for these ops' values only), or a plain object (spec fields such as { cost: 3 }) */
  extend<K extends OpNames<S>, F extends FragShape>(
    names: K | readonly K[],
    x: Fragment<F>,
  ): IR<WithMembers<S, K, F['value']>>;
  extend<K extends OpNames<S>>(names: K | readonly K[], x: OpSpec<any, any>): IR<S>;
  extend(names: string | readonly string[], x: unknown): unknown {
    for (const n of ([] as string[]).concat(names)) {
      const op = this.opNamed(n);
      if (x instanceof Fragment) x._installOn(op);
      else if (isPlain(x)) Object.assign(op.spec, x);
      else throw new TypeError(`extend('${n}', …) takes a fragment or a plain object, got ${describe(x)}`);
    }
    return this;
  }
  /** a builder of free expressions (an IR without blocks) */
  builder(): BuilderOf<S> {
    return makeBuilder(this, Fn._expression(this), null, {});
  }
  module(): Module<S> {
    return new Module(this);
  }
  /** evaluate a free expression with the ops' eval lambdas */
  eval(v: Value<S>, ctx: any = {}): any {
    const memo = new Map<Value<any>, unknown>();
    const go = (x: Value<any>): unknown => {
      if (memo.has(x)) return memo.get(x);
      const f = x.op.spec.eval;
      if (!f) throw new TkError(`${this.name} op '${x.kind}' has no eval: give it one to run it`);
      const r = f(x.args.map(go), x.attrs as any, ctx);
      memo.set(x, r);
      return r;
    };
    return go(v);
  }
}

// ------------------------------------------------------------------ values
const valueWhat = (t: Value<any>): string => `${t.op.ir.name} value ${t.ref} (${t.op.name})`;

function newValue(op: Op, fields: Record<string, unknown>): Value<any> {
  const raw = Object.create(op.proto);
  Object.assign(
    raw,
    {
      id: 0,
      op,
      args: [],
      attrs: {},
      uses: [],
      block: null,
      fn: null,
      targets: null,
      incomingBlocks: null,
      edgeArgc: null,
      name: null,
      loc: null,
      _origin: [],
      _history: [],
      _erased: false,
      _cloneOf: null,
      _useAt: [],
      _useSlot: [],
    },
    fields,
  );
  return strict(raw, valueWhat);
}

/**
 * Use lists with O(1) removal (CTK-JS-016 design-doc/01 §6.1 T4): each argument slot of a user remembers where its use
 * sits in the argument's `uses` (`_useAt`), and each entry of `uses` which slot of its user it is (`_useSlot`). Removing
 * a use moves the last entry into its place, so `uses` is in no particular order (toolkit 0.3.0).
 */
export function addUse(v: Value<any>, user: Value<any>, slot: number): void {
  user._useAt[slot] = v.uses.length;
  v.uses.push(user);
  v._useSlot.push(slot);
}
/** remove the use of `user`'s argument `slot` (still `user.args[slot]`) from that argument's use list */
export function removeUse(user: Value<any>, slot: number): void {
  const v = user.args[slot];
  const k = user._useAt[slot];
  if (checks() && (v.uses[k] !== user || v._useSlot[k] !== slot))
    throw new TkError(`${user.ref} (${user.kind}): its use of ${v.ref} at argument ${slot} is not where it was recorded`);
  const last = v.uses.length - 1;
  if (k !== last) {
    const u = v.uses[last],
      s = v._useSlot[last];
    v.uses[k] = u;
    v._useSlot[k] = s;
    u._useAt[s] = k;
  }
  v.uses.pop();
  v._useSlot.pop();
}
/** a terminator's edges in its block counted in (d = 1) or out (d = -1) of its targets' predecessors (T1) */
export function countEdges(t: Value<any>, d: 1 | -1): void {
  const from = t.block;
  if (!from || !t.targets) return;
  for (const to of t.targets) countEdge(from, to, d);
}
export function countEdge(from: Block<any>, to: Block<any>, d: 1 | -1): void {
  const n = (to._predEdges.get(from) ?? 0) + d;
  if (n > 0) to._predEdges.set(from, n);
  else to._predEdges.delete(from);
}
/** remove the uses of `user`'s arguments from `from` on (before the arguments array changes shape) */
export function removeUsesFrom(user: Value<any>, from: number): void {
  for (let i = from; i < user.args.length; i++) removeUse(user, i);
}
/** add the uses of `user`'s arguments from `from` on (after the arguments array changed shape) */
export function addUsesFrom(user: Value<any>, from: number): void {
  user._useAt.length = user.args.length;
  for (let i = from; i < user.args.length; i++) addUse(user.args[i], user, i);
}

/**
 * A value: an instance of an op, in a function's block or in a free expression graph. Values are made by builders,
 * never with `new`. Its type parameters are its IR's shape and its attributes; v.is('const') narrows it to that op's
 * value, whose attributes are typed fields (and v.attrs typed).
 */
export class Value<S extends Shape = any, A extends object = { [name: string]: any }> {
  /** the result's number; null for a value without a result (a terminator, a store) */
  declare id: number | null;
  declare op: Op;
  declare args: Val<S>[];
  declare attrs: A;
  /** the values that use this one, in no particular order (a value used twice by one user is listed twice) */
  declare uses: Val<S>[];
  declare block: Block<S> | null;
  declare fn: Fn<S>;
  /** a terminator's targets */
  declare targets: Block<S>[] | null;
  /** a phi's incoming blocks, one per argument */
  declare incomingBlocks: Block<S>[] | null;
  /** tk.frag.edges: how many of the arguments go to each target */
  declare edgeArgc: number[] | null;
  declare name: string | null;
  declare loc: Loc | null;
  declare _origin: unknown[];
  declare _history: HistoryEntry[];
  declare _erased: boolean;
  declare _cloneOf: Value<any> | null;
  /** per argument slot: where this value's use of it sits in that argument's `uses` (addUse) */
  declare _useAt: number[];
  /** per entry of `uses`: which argument slot of its user it is */
  declare _useSlot: number[];
  get kind(): OpNames<S> {
    return this.op.name as OpNames<S>;
  }
  get spec(): OpSpec {
    return this.op.spec;
  }
  get ir(): IR<S> {
    return this.op.ir;
  }
  /** no effect and not a terminator: removable when unused, movable */
  get pure(): boolean {
    return !this.op.spec.effect && !this.op.spec.terminator && this.op.name !== 'phi' && this.op.name !== 'arg';
  }
  /** does this value define a result? (terminators, stores and the like do not, and take no id) */
  get hasResult(): boolean {
    return this.id !== null;
  }
  get ref(): string {
    return this.name === null && this.id === null ? this.kind : '%' + (this.name ?? this.id);
  }
  /** the value after this one in its block; null for the last, or for a value in no block (0.3.0) */
  get next(): Val<S> | null {
    const b = this.block;
    if (!b) return null;
    const k = b._indexOf(this);
    return (b._values[k + 1] as Val<S> | undefined) ?? null;
  }
  get erased(): boolean {
    return this._erased;
  }
  arg(i: number): Val<S> {
    if (!(i >= 0 && i < this.args.length))
      throw new TypeError(`${this.ref} (${this.kind}) has ${this.args.length} args: arg(${i}) does not exist`);
    return this.args[i];
  }
  /** v.is('const'), v.is('const', { value: 2 }); narrows v to a value of that op */
  is<K extends OpNames<S>>(kind: K, attrs?: Partial<AttrsOf<S, K>>): this is ValOf<S, K> {
    if (this.op.name !== kind) {
      if (!this.ir.ops.has(kind))
        throw new TypeError(`is('${kind}'): ${this.ir.name} has no op '${kind}'${didYouMean(kind, this.ir.opNames)}`);
      return false;
    }
    if (attrs)
      for (const k of Object.keys(attrs))
        if ((this.attrs as Record<string, unknown>)[k] !== (attrs as Record<string, unknown>)[k]) return false;
    return true;
  }
  named(n: string | null): this {
    this.name = n;
    return this;
  }
  /** replace every use with x (a value, or a function of a builder placed before this value); then erase this */
  replaceWith(x: Value<S> | ((b: BuilderOf<S>) => Value<S>)): Val<S> {
    const fn = this.fn;
    fn._writable();
    if (this._erased) throw new TkError(`${this.ref} (${this.kind}) was erased: it cannot be replaced`);
    const by = currentBy();
    const r: unknown =
      typeof x === 'function' ? x(makeBuilder(this.ir, fn, this.block, { before: this, origin: [this], by })) : x;
    if (!(r instanceof Value))
      throw new TypeError(`replaceWith(…) needs a value or a function returning one, got ${describe(r)}`);
    if (r.fn !== fn) throw new TkError(`replaceWith: ${r.ref} belongs to ${r.fn.name}, not ${fn.name}`);
    if (r === this) return r as Val<S>;
    for (const u of [...this.uses]) u._swapArg(this, r);
    for (const a of FOLLOWING) if (a.has(this) && !a.has(r)) a.set(r, a.get(this));
    if (this.name && !r.name) r.name = this.name; // a name belongs to what the value computes
    if (fn.root === this) fn.root = r;
    this._detach(by, `replaced by ${r.ref}`);
    fn._log(by, 'replace', this);
    return r as Val<S>;
  }
  /** every use of this value reads x instead; this value stays, unused, for dce (replaceWith erases it at once) */
  replaceUses(x: Value<S>): this {
    const fn = this.fn;
    fn._writable();
    if (!(x instanceof Value)) throw new TypeError(`replaceUses(…) needs a value, got ${describe(x)}`);
    if (x.fn !== fn) throw new TkError(`replaceUses: ${x.ref} belongs to ${x.fn.name}, not ${fn.name}`);
    if (x === this || !this.uses.length) return this;
    const by = currentBy();
    for (const u of [...this.uses]) u._swapArg(this, x);
    this._history.push({ by, what: `uses moved to ${x.ref}` });
    fn._log(by, 'replace-uses', this);
    return this;
  }
  /** remove a value nothing uses */
  erase(): void {
    const fn = this.fn;
    fn._writable();
    if (this._erased) return;
    if (this.uses.length) {
      const users = this.uses.map(
        u => (u.op.terminator ? u.kind : `${u.ref} (${u.kind})`) + (u.block ? ` in ${u.block.name}` : ''),
      );
      const n = this.uses.length;
      throw new TkError(
        `cannot erase ${this.ref} (${this.kind}): ${n === 1 ? '1 use remains' : `${n} uses remain`} ` +
          `(${users.join(', ')}): replaceWith(…) first`,
      );
    }
    const by = currentBy();
    this._detach(by, 'erased');
    fn._log(by, 'erase', this);
  }
  /**
   * move to a block: before its terminator (or last, while it has none), or at { before: value } of that block. With
   * { before }, the block may be the value's own (a move within the block).
   */
  moveTo(block: Block<S>, at: { before?: Value<S> } = {}): this {
    const fn = this.fn;
    fn._writable();
    if (block.fn !== fn) throw new TkError(`moveTo: block ${block.name} is in ${block.fn.name}, not ${fn.name}`);
    const before = at.before;
    if (before !== undefined && (!(before instanceof Value) || before.block !== block))
      throw new TkError(`moveTo: ${describe(before)} is not a value of block ${block.name}`);
    if (before === this) return this;
    if (this.block === block && before === undefined) return this;
    const from = this.block!;
    if (this.targets) countEdges(this, -1);
    from._values.splice(from._indexOf(this), 1);
    const t = before ?? block.terminator;
    if (t) block._values.splice(t === block.terminator ? block._values.length - 1 : block._indexOf(t), 0, this);
    else block._values.push(this);
    this.block = block;
    if (this.targets) countEdges(this, 1);
    const by = currentBy();
    this._history.push({ by, what: `moved to ${block.name}` });
    fn._log(by, 'move', this);
    return this;
  }
  /** set an attribute (undefined removes an optional one), checked against the op's attrs */
  setAttr(name: string, v: unknown): this {
    this.fn._writable();
    const names = this.op.attrNames;
    if (!names.includes(name))
      throw new TypeError(
        `${this.kind} has no attr '${name}'${didYouMean(name, names)} (attrs: ${names.join(', ') || 'none'})`,
      );
    const t = this.op.attrs[name];
    if (v === undefined ? !t.endsWith('?') : !typeOk(t, v))
      throw new TypeError(`${this.kind}.${name} is ${t}, got ${describe(v)}`);
    if (v === undefined) delete (this.attrs as Record<string, unknown>)[name];
    else (this.attrs as Record<string, unknown>)[name] = v;
    const by = currentBy();
    this._history.push({ by, what: `attr ${name} set` });
    this.fn._log(by, 'set-attr', this);
    return this;
  }
  setArg(i: number, v: Value<S>): this {
    this.fn._writable();
    this.arg(i);
    removeUse(this, i);
    this.args[i] = v as Val<S>;
    addUse(v, this, i);
    const by = currentBy();
    this._history.push({ by, what: `arg ${i} set to ${v.ref}` });
    this.fn._log(by, 'set-arg', this);
    return this;
  }
  swapArgs(): this {
    this.fn._writable();
    if (this.args.length !== 2)
      throw new TypeError(`swapArgs: ${this.ref} (${this.kind}) has ${this.args.length} args, not 2`);
    removeUsesFrom(this, 0);
    this.args.reverse();
    addUsesFrom(this, 0);
    const by = currentBy();
    this._history.push({ by, what: 'args swapped' });
    this.fn._log(by, 'set-arg', this);
    return this;
  }
  /** a free expression: run a pass on the graph this value is the root of; returns the (possibly new) root */
  apply(pass: Applicable): Val<S> {
    if (!this.fn.expr)
      throw new TypeError(`${this.ref} is in function ${this.fn.name}: apply passes to the function or module`);
    this.fn.root = this;
    applyPass(pass, this.fn);
    return this.fn.root as Val<S>;
  }
  /** the values (or source records) this value was made from */
  origin(): Val<any>[] {
    return [...this._origin] as Val<any>[];
  }
  /** who did what to this value */
  history(): string[] {
    return this._history.map(e => (e.what === 'created' ? `created by ${e.by}` : `${e.by}: ${e.what}`));
  }
  trace(): Trace {
    return trace(this);
  }
  _swapArg(old: Value<any>, nu: Value<any>): void {
    for (let i = 0; i < this.args.length; i++)
      if (this.args[i] === old) {
        removeUse(this, i);
        this.args[i] = nu as Val<S>;
        addUse(nu, this, i);
      }
  }
  _detach(by: string, why: string): void {
    removeUsesFrom(this, 0);
    if (this.targets) countEdges(this, -1);
    if (this.block) this.block._values.splice(this.block._indexOf(this), 1);
    else if (this.fn.expr) this.fn._exprValues.splice(this.fn._exprValues.indexOf(this), 1);
    this._erased = true;
    this._history.push({ by, what: why });
  }
  /** a free expression as a tree; a value in a function as an instruction */
  toString(): string {
    if (this.fn && this.fn.expr) {
      const attrs = this.op.attrNames.map(k => fmt((this.attrs as Record<string, unknown>)[k]));
      if (!this.args.length) return attrs.length ? `${this.kind} ${attrs.join(' ')}` : this.kind;
      return `${this.kind}(${[...this.args.map(a => String(a)), ...attrs].join(', ')})`;
    }
    if (this.op.spec.format) {
      // an op that prints itself: format(value) gives the text after '=' (or the whole line, without a result)
      const body = this.op.spec.format(this as any);
      return this.hasResult ? `${this.ref} = ${body}` : body;
    }
    let parts: string[];
    if (this.incomingBlocks) {
      const inc = this.incomingBlocks;
      parts = [`[${this.args.map((a, i) => `${inc[i].name}: ${a.ref}`).join(', ')}]`];
    } else {
      const own = this.edgeArgc ? this.args.length - this.edgeArgc.reduce((a, b) => a + b, 0) : this.args.length;
      parts = this.args.slice(0, own).map(a => a.ref);
      const at = this.attrs as Record<string, unknown>;
      const names = this.op.attrNames.filter(k => at[k] !== undefined);
      if (names.length === 1 && this.op.attrNames.length === 1) parts.push(fmt(at[names[0]]));
      else for (const k of names) parts.push(`${k}=${fmt(at[k])}`);
    }
    if (this.targets) {
      const argc = this.edgeArgc;
      let at = this.args.length - (argc ? argc.reduce((a, b) => a + b, 0) : 0);
      parts.push(
        ...this.targets.map((t, k) => {
          if (!argc) return t.name;
          const xs = this.args.slice(at, (at += argc[k]));
          return `${t.name}(${xs.map(x => x.ref).join(', ')})`;
        }),
      );
    }
    const body = parts.length ? `${this.kind} ${parts.join(', ')}` : this.kind;
    return this.hasResult ? `${this.ref} = ${body}` : body;
  }
  print(): this {
    print(String(this));
    return this;
  }
}

// ------------------------------------------------------------------ blocks, functions, modules
export class Block<S extends Shape = any> {
  declare fn: Fn<S>;
  declare _name: string;
  declare _values: Val<S>[];
  /** the blocks whose terminators go to this one, each with the number of its edges that do (T1: kept as edges are
   * made and unmade, in the order they were made) */
  declare _predEdges: Map<Block<S>, number>;
  /** where in _values the last position search ended (T5: _indexOf looks there first) */
  declare _hint: number;
  constructor(fn: Fn<S>, name: string) {
    this.fn = fn;
    this._name = name;
    fn._nameBlock(name, 1);
    this._values = [];
    this._predEdges = new Map();
    this._hint = 0;
    return strict(this, t => `block ${t.name}`);
  }
  /** its name, unique in its function as addBlock gives it (a rename keeps the function's set of names) */
  get name(): string {
    return this._name;
  }
  set name(n: string) {
    this.fn._nameBlock(this._name, -1);
    this._name = n;
    this.fn._nameBlock(n, 1);
  }
  values(): Val<S>[] {
    return [...this._values];
  }
  /** remove this block and everything in it (see fn.removeBlocks) */
  remove(): void {
    this.fn.removeBlocks([this]);
  }
  get terminator(): Val<S> | null {
    const l = this._values[this._values.length - 1];
    return l && l.op.terminator ? l : null;
  }
  get succs(): Block<S>[] {
    return this.terminator?.targets ?? [];
  }
  /** the blocks whose terminators go to this one, each once, in the order their edges were made (a copy) */
  get preds(): Block<S>[] {
    return [...this._predEdges.keys()];
  }
  /** the leading values of one kind (_insert keeps a block's parameters, and its phis, first) */
  _leadingCount(kind: string): number {
    const vs = this._values;
    let n = 0;
    while (n < vs.length && vs[n].kind === kind) n++;
    return n;
  }
  _leading(kind: string): Val<S>[] {
    const vs = this._values;
    let n = 0;
    while (n < vs.length && vs[n].kind === kind) n++;
    return vs.slice(0, n);
  }
  get phis(): Val<S>[] {
    return this._leading('phi');
  }
  /** the block's parameters (tk.frag.edges): values its incoming edges pass */
  get params(): Val<S>[] {
    return this._leading('arg');
  }
  /** an edge to this block, passing these values to its parameters (tk.frag.edges terminators take edges) */
  to(...args: Value<S>[]): Edge<S> {
    return { block: this, args: args as Val<S>[] };
  }
  /**
   * v's position in the block, -1 if it is not there (T5). The search starts where the last one ended and goes outward:
   * a pass that walks a block and inserts or erases as it goes finds each place after a few steps, where an indexOf
   * from the start made the walk quadratic in the block's size.
   */
  _indexOf(v: Value<S>): number {
    const vs = this._values as Value<S>[];
    const n = vs.length;
    const h = this._hint < n ? this._hint : n - 1;
    for (let d = 0; h + d < n || h - d >= 0; d++) {
      if (h + d < n && vs[h + d] === v) return (this._hint = h + d);
      if (h - d >= 0 && vs[h - d] === v) return (this._hint = h - d);
    }
    return -1;
  }
  _insert(v: Value<S>, before?: Value<S> | null): void {
    const x = v as Val<S>;
    if (before) {
      const k = this._indexOf(before);
      if (k < 0) throw new TkError(`${before.ref} is not in block ${this.name}`);
      this._values.splice(k, 0, x);
    } else if (v.kind === 'arg') {
      this._values.splice(this._leadingCount('arg'), 0, x);
    } else if (v.kind === 'phi') {
      this._values.splice(this._leadingCount('phi'), 0, x);
    } else {
      const t = this.terminator;
      if (t) throw new TkError(`block ${this.name} already ends with ${t.kind}: b.at(another block) first`);
      this._values.push(x);
    }
    v.block = this;
  }
  toString(): string {
    return this.name;
  }
}

/** where a builder puts what it makes, and what it records */
interface Place {
  block?: Block<any> | null;
  before?: Value<any> | null;
  origin?: unknown[];
  by?: string | null;
  loc?: Loc | null;
  id?: number;
  targets?: Block<any>[];
  edgeArgc?: number[];
}

/** a graph view: the nodes, an entry, and each node's successors (the standard library's graph algorithms take one) */
export interface GraphView<N> {
  nodes: N[];
  entry?: N;
  succ(n: N): N[];
}

export class Fn<S extends Shape = any> {
  declare module: Module<S> | null;
  declare name: string;
  declare ir: IR<S>;
  /** an expression graph (an IR without blocks), not a function */
  declare expr: boolean;
  declare blocks: Block<S>[];
  declare params: Val<S>[];
  declare entry: Block<S>;
  /** an expression graph's root */
  declare root: Value<S> | null;
  declare revision: number;
  declare cfgRevision: number;
  declare _exprValues: Val<S>[];
  /** the id the next value with a result takes */
  declare nextId: number;
  /** whatever a frontend keeps about the function (return count, flags, …) */
  declare meta: Record<string, any>;
  declare _cache: Map<unknown, { rev: number; result: unknown }>;
  /** how many blocks have each name (addBlock's uniqueness check, T6) */
  declare _blockNames: Map<string, number>;
  constructor(module: Module<S> | null, name: string, ir: IR<S>, expr: boolean) {
    this.module = module;
    this.name = name;
    this.ir = ir;
    this.expr = expr;
    this.blocks = [];
    this.params = [];
    this.entry = null as unknown as Block<S>; // set as soon as the function gets its first block
    this.root = null;
    this.revision = 0;
    this.cfgRevision = 0;
    this._exprValues = [];
    this.nextId = 0;
    this.meta = {};
    this._cache = new Map();
    this._blockNames = new Map();
    return strict(this, t => (t.expr ? 'expression graph' : `function ${t.name}`));
  }
  static _expression<S extends Shape>(ir: IR<S>): Fn<S> {
    return new Fn<S>(null, '(expression)', ir, true);
  }
  _writable(): void {
    this.module?._writable();
  }
  _nameBlock(name: string, d: number): void {
    const n = (this._blockNames.get(name) ?? 0) + d;
    if (n > 0) this._blockNames.set(name, n);
    else this._blockNames.delete(name);
  }

  _log(by: string, what: string, value?: Value<any>): void {
    this.revision++;
    // the control flow: blocks added or removed, a terminator made, erased, moved or replaced, an edge given another
    // target; not a terminator's operands or attributes
    if (what === 'block' || what === 'set-edge' || (value && value.op.terminator && (what === 'create' || what === 'erase' || what === 'move' || what === 'replace'))) this.cfgRevision++;
    if (this.module) {
      this.module.revision++;
      this.module.log.push({ fn: this.name, by, what, value });
    }
  }
  _create(op: Op, args: Value<any>[], attrs: object, place: Place): Val<S> {
    this._writable();
    const by = place.by ?? currentBy();
    const v = newValue(op, {
      id: op.hasResult(attrs) ? (place.id ?? this.nextId++) : null,
      args: [...args],
      attrs: { ...attrs },
      fn: this,
      targets: place.targets ?? null,
      edgeArgc: place.edgeArgc ?? null,
      incomingBlocks: op.name === 'phi' ? [] : null,
      loc: place.loc ?? null,
      _origin: [...(place.origin ?? [])],
      _history: [{ by, what: 'created' }],
    });
    addUsesFrom(v, 0);
    if (place.block) {
      place.block._insert(v, place.before);
      if (v.targets) countEdges(v, 1);
    }
    else if (this.expr) this._exprValues.push(v as Val<S>);
    else if (op.name !== 'param') throw new TkError(`no current block to put ${op.name} in: b.at(block) first`);
    this._log(by, 'create', v);
    return v as Val<S>;
  }
  /** erase values together: every use of each must be another of them (a dead set, whatever its order) */
  eraseAll(values: Iterable<Value<S>>): number {
    this._writable();
    const set = new Set<Value<any>>(values);
    for (const v of set) {
      if (v.fn !== this) throw new TkError(`eraseAll: ${v.ref} belongs to ${v.fn.name}, not ${this.name}`);
      const outside = v.uses.find(u => !set.has(u));
      if (outside)
        throw new TkError(
          `eraseAll: ${v.ref} (${v.kind}) is used by ${outside.ref} (${outside.kind}), which is not erased with it`,
        );
    }
    const by = currentBy();
    for (const v of set) if (!v._erased) v._detach(by, 'erased');
    for (const v of set) this._log(by, 'erase', v);
    return set.size;
  }
  /** a builder on this function: at the end of a block (default: the entry), or just before a value */
  builder(at: Block<S> | Value<S> = this.entry): BuilderOf<S> {
    this._writable();
    if (at instanceof Value) {
      if (at.fn !== this || !at.block) throw new TkError(`builder: ${at.ref} is not a value in ${this.name}'s blocks`);
      return makeBuilder(this.ir, this, at.block, { before: at, by: currentBy() });
    }
    if (!(at instanceof Block) || at.fn !== this)
      throw new TypeError(`builder(…) takes a block or a value of ${this.name}, got ${describe(at)}`);
    return makeBuilder(this.ir, this, at, { by: currentBy() });
  }
  /**
   * remove blocks with everything in them. No block that stays may branch to one of them, and a value in them may be
   * used only by values in them (the entry cannot go).
   */
  removeBlocks(blocks: Iterable<Block<S>>): number {
    this._writable();
    const set = new Set(blocks);
    if (!set.size) return 0;
    for (const b of set) {
      if (b.fn !== this) throw new TkError(`removeBlocks: block ${b.name} is in ${b.fn.name}, not ${this.name}`);
      if (b === this.entry) throw new TkError(`removeBlocks: ${b.name} is the entry of ${this.name}`);
    }
    for (const b of this.blocks) {
      if (set.has(b)) continue;
      const to = b.succs.find(s => set.has(s));
      if (to) throw new TkError(`removeBlocks: ${b.name} still branches to ${to.name}`);
    }
    this.eraseAll([...set].flatMap(b => b._values));
    this.blocks = this.blocks.filter(b => !set.has(b));
    for (const b of set) this._nameBlock(b.name, -1);
    this._log(currentBy(), 'block');
    return set.size;
  }
  /** put the function's blocks in this order: the same blocks, each once, the entry first */
  orderBlocks(blocks: Block<S>[]): this {
    this._writable();
    const mine = new Set(this.blocks);
    const given = new Set(blocks);
    if (blocks.length !== this.blocks.length || given.size !== blocks.length || blocks.some(b => !mine.has(b)))
      throw new TkError(`orderBlocks: not an order of the blocks of ${this.name}`);
    if (blocks[0] !== this.entry) throw new TkError(`orderBlocks: the entry ${this.entry.name} must stay first`);
    this.blocks.splice(0, this.blocks.length, ...blocks);
    this._log(currentBy(), 'order');
    return this;
  }
  /**
   * a new block (it does not move the builder), last, or at { before: block } or { after: block }; a block put before
   * the entry becomes the entry
   */
  addBlock(name?: string | null, at: { before?: Block<S>; after?: Block<S> } = {}): Block<S> {
    this._writable();
    let n = name ?? `b${this.blocks.length}`;
    while (this._blockNames.has(n)) n += "'";
    const b = new Block<S>(this, n);
    const ref = at.before ?? at.after;
    if (ref === undefined) this.blocks.push(b);
    else {
      const k = this.blocks.indexOf(ref);
      if (k < 0) throw new TkError(`addBlock: ${describe(ref)} is not a block of ${this.name}`);
      this.blocks.splice(at.before ? k : k + 1, 0, b);
      if (at.before === this.entry) this.entry = b;
    }
    this._log(currentBy(), 'block');
    return b;
  }
  block(name: string): Block<S> {
    const b = this.blocks.find(x => x.name === name);
    if (!b)
      throw new TypeError(
        `function ${this.name} has no block '${name}'${didYouMean(
          name,
          this.blocks.map(x => x.name),
        )}`,
      );
    return b;
  }
  /** the values in block order (an expression graph: in creation order), optionally of one op */
  values(): Val<S>[];
  values<K extends OpNames<S>>(kind: K): ValOf<S, K>[];
  values(kind?: string): Val<S>[] {
    if (kind !== undefined) this.ir.opNamed(kind);
    const all = this.expr ? [...this._exprValues] : this.blocks.flatMap(b => b._values);
    return kind === undefined ? all : all.filter(v => v.kind === kind);
  }
  get size(): number {
    return this.values().length;
  }
  /** the block graph, as a view the standard library's graph algorithms take */
  get graph(): GraphView<Block<S>> & { entry: Block<S> } {
    return { nodes: this.blocks, entry: this.entry, succ: b => b.succs };
  }
  /** an analysis' result for this revision (computed once, then cached) */
  get<A extends AnalysisLike>(analysis: A): ResultOf<A> {
    const a = analysis as any;
    const compute = typeof a === 'function' ? a : a?.compute;
    if (typeof compute !== 'function')
      throw new TypeError(
        `get(…) needs an analysis (tk.analysis(…) or a function of a function), got ${describe(analysis)}`,
      );
    const name = a.analysisName ?? a.name ?? 'analysis';
    const rev = () => (a.on === 'cfg' ? this.cfgRevision : this.revision);
    const c = this._cache.get(analysis);
    if (c && c.rev === rev()) return c.result as ResultOf<A>;
    const at = rev();
    const result = guard(compute(this), () => {
      if (rev() !== at)
        throw new TkError(
          `${name} of ${this.name} is from revision ${at}, and ${this.name} is now at revision ${rev()}: ` +
            `call ${this.name}.get(${name}) again`,
        );
    });
    this._cache.set(analysis, { rev: at, result });
    return result as ResultOf<A>;
  }
  apply(pass: Applicable): this {
    applyPass(pass, this);
    return this;
  }
  _cloneInto(module: Module<S>): Fn<S> {
    const g = new Fn<S>(module, this.name, this.ir, false);
    const map = new Map<Value<any>, Value<any>>();
    const bmap = new Map<Block<S>, Block<S>>();
    for (const b of this.blocks) {
      const nb = new Block<S>(g, b.name);
      g.blocks.push(nb);
      bmap.set(b, nb);
      for (const a of ALL_ATTRS) if (a.has(b)) a.set(nb, a.get(b));
    }
    g.entry = bmap.get(this.entry)!;
    const copy = (v: Value<any>): Val<S> => {
      const c = newValue(v.op, {
        id: v.id,
        attrs: { ...v.attrs },
        fn: g,
        name: v.name,
        loc: v.loc,
        _origin: [v],
        _history: [],
        _cloneOf: v,
      });
      for (const a of ALL_ATTRS) if (a.has(v)) a.set(c, a.get(v));
      map.set(v, c);
      return c as Val<S>;
    };
    g.params = this.params.map(copy);
    for (const b of this.blocks)
      for (const v of b._values) {
        const c = copy(v);
        c.block = bmap.get(b)!;
        c.block._values.push(c);
      }
    for (const [v, c] of map) {
      c.args = v.args.map(a => map.get(a)!);
      addUsesFrom(c, 0);
      c.targets = v.targets ? v.targets.map(t => bmap.get(t)!) : null;
      if (c.targets) countEdges(c, 1);
      c.incomingBlocks = v.incomingBlocks ? v.incomingBlocks.map(t => bmap.get(t)!) : null;
      c.edgeArgc = v.edgeArgc ? [...v.edgeArgc] : null;
    }
    g.nextId = this.nextId;
    g.meta = copyData(this.meta);
    return g;
  }
  toString(): string {
    const lines = [`fn ${this.name}(${this.params.map(p => p.ref).join(', ')}) {`];
    for (const b of this.blocks) {
      lines.push(`  ${b.name}:`);
      for (const v of b._values) lines.push(`    ${v}`);
    }
    lines.push('}');
    return lines.join('\n');
  }
  print(): this {
    print(String(this));
    return this;
  }
}

/** what module.diff gives */
export interface Diff {
  events: LogEvent[];
  toString(): string;
  print(): Diff;
}

export class Module<S extends Shape = any> {
  declare ir: IR<S>;
  declare revision: number;
  declare log: LogEvent[];
  declare readOnly: boolean;
  declare label: string;
  /** what tk.choose picked, with each alternative's cost (and the function, when it chose per function) */
  declare choices: { fn?: string; picked: string; costs: { name: string; cost: number }[] }[];
  declare _fns: Map<string, Fn<S>>;
  declare _snapFrom: Module<S> | null;
  declare _snapLog: number;
  /** whatever a frontend keeps about the module (globals, …) */
  declare meta: Record<string, any>;
  constructor(ir: IR<S>) {
    this.ir = ir;
    this.revision = 0;
    this.log = [];
    this.readOnly = false;
    this.label = 'module';
    this.choices = [];
    this._fns = new Map();
    this._snapFrom = null;
    this._snapLog = 0;
    this.meta = {};
    return strict(this, t => `${t.ir.name} module`);
  }
  /**
   * fn(name) finds a function; fn(name, params, (b, ...params) => { … }, opts?) defines one. opts.entry names the entry
   * block; opts.ids gives the parameters' ids (as an importer needs). A parameter named null has no name.
   */
  fn(name: string): Fn<S>;
  fn<const P extends readonly (string | null)[]>(
    name: string,
    params: P,
    body?: (b: BuilderOf<S>, ...params: { -readonly [I in keyof P]: Val<S> }) => unknown,
    opts?: { entry?: string; ids?: number[] },
  ): Fn<S>;
  fn(
    name: string,
    params?: readonly (string | null)[],
    body?: (b: BuilderOf<S>, ...params: any[]) => unknown,
    opts: { entry?: string; ids?: number[] } = {},
  ): Fn<S> {
    if (params === undefined) {
      const f = this._fns.get(name);
      if (!f) throw new TypeError(`module has no function '${name}'${didYouMean(name, [...this._fns.keys()])}`);
      return f;
    }
    if (!this.ir.hasBlocks) throw new TypeError(`${this.ir.name} has no blocks: .use(tk.frag.cfg) to define functions`);
    if (this._fns.has(name)) throw new TypeError(`module already has a function '${name}'`);
    const f = new Fn<S>(this, name, this.ir, false);
    // built by the pass, lowering or stage running (a front end's lowering under tk.stage), else by 'build'
    const by = currentBy() === 'user' ? 'build' : currentBy();
    withBy(by, () => {
      f.entry = f.addBlock(opts.entry ?? 'entry');
      f.params = params.map((p, i) => {
        const v = f._create(this.ir.ops.get('param')!, [], { index: i }, { id: opts.ids?.[i] });
        return p === null ? v : v.named(p);
      });
      if (body) body(makeBuilder(this.ir, f, f.entry, { by }), ...f.params);
    });
    this._fns.set(name, f);
    return f;
  }
  get fns(): Fn<S>[] {
    return [...this._fns.values()];
  }
  _writable(): void {
    if (this.readOnly) throw new TkError(`snapshot ${this.label} is read-only: .clone() gives an editable copy`);
  }
  /** remove a function from the module */
  remove(name: string): this {
    this._writable();
    this.fn(name);
    this._fns.delete(name);
    this.revision++;
    this.log.push({ fn: name, by: currentBy(), what: 'remove' });
    return this;
  }
  get size(): number {
    return this.fns.reduce((n, f) => n + f.size, 0);
  }
  apply(pass: Applicable): this {
    applyPass(pass, this);
    return this;
  }
  /** run a function with the ops' eval lambdas (control flow through the terminators' control lambdas) */
  run(name: string, args: unknown[] = [], ctx: { fuel?: number; [k: string]: any } = {}): any {
    const f = this.fn(name);
    const env = new Map<Value<any>, unknown>(f.params.map((p, i) => [p, args[i]]));
    const val = (x: Value<any>, at: Value<any>): unknown => {
      if (!env.has(x)) throw new TkError(`${at.ref} (${at.kind}) reads ${x.ref} before it is computed`);
      return env.get(x);
    };
    let blk = f.entry;
    let prev: Block<S> | null = null;
    let passed: unknown[] = [];
    let fuel = ctx.fuel ?? 10_000_000;
    for (;;) {
      blk.params.forEach((p, i) => env.set(p, passed[i]));
      const phis = blk.phis;
      const incoming = phis.map(p => {
        const k = p.incomingBlocks!.indexOf(prev!);
        if (k < 0)
          throw new TkError(`phi ${p.ref} in ${blk.name} has no value for the edge from ${prev ? prev.name : 'the start'}`);
        return val(p.args[k], p);
      });
      phis.forEach((p, i) => env.set(p, incoming[i]));
      let next: Block<S> | null = null;
      for (const v of blk._values) {
        if (v.kind === 'phi' || v.kind === 'arg') continue;
        if (--fuel < 0) throw new TkError(`run ${name}: out of fuel (ctx.fuel) in block ${blk.name}`);
        const a = v.args.map(x => val(x, v));
        if (v.op.terminator) {
          const argc = v.edgeArgc;
          const nEdge = argc ? argc.reduce((x, y) => x + y, 0) : 0;
          const c = v.op.spec.control!(a.slice(0, a.length - nEdge), v.targets ?? [], ctx, v as any);
          if (c && typeof c === 'object' && 'ret' in c) return c.ret;
          if (typeof c === 'number') {
            // an edge index (tk.frag.edges): its values go to the target's parameters
            let at = a.length - nEdge;
            for (let k = 0; k < c; k++) at += argc![k];
            passed = a.slice(at, at + argc![c]);
            next = v.targets![c];
          } else {
            passed = [];
            next = (c ?? null) as Block<S> | null;
          }
          break;
        }
        if (!v.op.spec.eval) throw new TkError(`${this.ir.name} op '${v.kind}' has no eval: give it one to run it`);
        env.set(v, v.op.spec.eval(a, v.attrs as any, ctx));
      }
      if (!next) throw new TkError(`block ${blk.name} of ${name} has no terminator`);
      prev = blk;
      blk = next;
    }
  }
  /** an editable copy; every value's origin is the value it copies */
  clone(): Module<S> {
    const m = new Module<S>(this.ir);
    for (const f of this.fns) m._fns.set(f.name, f._cloneInto(m));
    m.meta = copyData(this.meta);
    return m;
  }
  /** a read-only copy that diff() compares against */
  snapshot(): Module<S> {
    const s = this.clone();
    s.readOnly = true;
    s.label = `r${this.revision}`;
    s._snapFrom = this;
    s._snapLog = this.log.length;
    return s;
  }
  /** what happened since a snapshot of this module, by function and by pass */
  diff(snap: Module<S>): Diff {
    if (!snap || snap._snapFrom !== this) throw new TypeError('diff(…) takes a snapshot of this module (module.snapshot())');
    const events = this.log.slice(snap._snapLog);
    const lines: string[] = [];
    for (const f of this.fns) {
      const before = snap._fns.has(f.name) ? snap.fn(f.name).size : 0;
      const mine = events.filter(e => e.fn === f.name && e.what !== 'block');
      if (!mine.length) continue;
      lines.push(`${f.name}  ${before} -> ${f.size} values`);
      const by = new Map<string, Map<string, number>>();
      for (const e of mine) {
        const m = by.get(e.by) ?? new Map<string, number>();
        m.set(e.what, (m.get(e.what) ?? 0) + 1);
        by.set(e.by, m);
      }
      for (const [who, m] of by) lines.push(`  ${who}: ${[...m].map(([w, n]) => `${w} ${n}`).join(', ')}`);
    }
    const text = lines.join('\n');
    return {
      events,
      toString: () => text,
      print() {
        print(text);
        return this;
      },
    };
  }
  /**
   * take another module's functions, or only the named ones, each in place of the function of its name (tk.choose
   * keeps the winner this way)
   */
  adopt(other: Module<S>, names?: string[]): this {
    this._writable();
    if (names) {
      const fns = names.map(n => other.fn(n));
      for (const f of fns) {
        this._fns.set(f.name, f);
        f.module = this;
        this.revision++;
        this.log.push({ fn: f.name, by: currentBy(), what: 'adopt' });
      }
      return this;
    }
    this._fns = new Map(other._fns);
    for (const f of this.fns) f.module = this;
    this.revision++;
    this.log.push({ fn: '*', by: currentBy(), what: 'adopt' });
    return this;
  }
  toString(): string {
    return this.fns.map(String).join('\n');
  }
  print(): this {
    print(String(this));
    return this;
  }
}

// ------------------------------------------------------------------ builders
/**
 * A builder's own members. A builder of an IR also has one method per op and its fragments' members: its type is
 * BuilderOf<S> (types.ts). Builders are made by IR.builder(), Fn.builder(), Module.fn and the lambdas of replaceWith,
 * rules and lowerings, never with `new`.
 */
export class Builder<S extends Shape = any> {
  declare ir: IR<S>;
  declare fn: Fn<S>;
  /** the builder as its callers see it (with checks on, the proxy) */
  declare self: BuilderOf<S>;
  declare _cur: Block<S> | null;
  declare _before: Value<S> | null;
  declare _origin: unknown[];
  declare _by: string | null;
  declare _loc: Loc | null;
  declare _id: number | undefined;
  get current(): Block<S> {
    return this._cur!;
  }
  get entry(): Block<S> {
    return this.fn.entry;
  }
  /** continue at the end of a block */
  at(block: Block<S>): this {
    if (block.fn !== this.fn)
      throw new TkError(`at(${block.name}): the block belongs to ${block.fn.name}, not ${this.fn.name}`);
    this._cur = block;
    this._before = null;
    return this.self as unknown as this;
  }
  /** insert before a value */
  before(v: Value<S>): this {
    this._cur = v.block;
    this._before = v;
    return this.self as unknown as this;
  }
  /** a new block of the function (see fn.addBlock: last, or at { before } / { after }); the builder stays where it is */
  block(name?: string | null, at?: { before?: Block<S>; after?: Block<S> }): Block<S> {
    return this.fn.addBlock(name, at);
  }
  /** the id the next value takes (an importer keeps the numbering it reads) */
  id(n: number): this {
    this._id = n;
    return this.self as unknown as this;
  }
  /** the source position the next values come from (shows at the end of a trace); loc(null) forgets it */
  loc(where: string | null | undefined, text?: string): this {
    this._loc = where === null || where === undefined ? null : { where, text: text ?? '' };
    return this.self as unknown as this;
  }
  /**
   * the values the next values are made from: their origin(), which a trace follows (a pass that rebuilds values
   * names what each rebuilt value stands for); origin() forgets them
   */
  origin(...values: Value<any>[]): this {
    for (const v of values) if (!(v instanceof Value)) throw new TypeError(`origin(…) takes values, got ${describe(v)}`);
    this._origin = values;
    return this.self as unknown as this;
  }
  _make(op: Op, a: unknown[], extra: Place = {}): Val<S> {
    let n = 0;
    while (n < a.length && a[n] instanceof Value) n++;
    if (op.args !== '*' && n !== op.args)
      throw new TypeError(`${op.name} takes ${op.args} arg${op.args === 1 ? '' : 's'}, got ${n}`);
    const args = a.slice(0, n) as Value<any>[];
    const rest = a.slice(n);
    const names = op.attrNames;
    let attrs: Record<string, unknown> = {};
    if (rest.length === 1 && isPlain(rest[0])) {
      attrs = rest[0];
      for (const k of Object.keys(attrs))
        if (!names.includes(k))
          throw new TypeError(
            `${op.name} has no attr '${k}'${didYouMean(k, names)} (attrs: ${names.join(', ') || 'none'})`,
          );
    } else if (rest.length === names.length) {
      names.forEach((k, i) => (attrs[k] = rest[i]));
    } else if (rest.length) {
      throw new TypeError(
        `${op.name} takes ${op.args} args and the attrs {${names.join(', ')}}; got ${describe(rest[0])} after the args`,
      );
    }
    for (const k of names) {
      const t = op.attrs[k];
      if (attrs[k] === undefined && !t.endsWith('?')) throw new TypeError(`${op.name} needs attr '${k}' (${t})`);
      if (!typeOk(t, attrs[k])) throw new TypeError(`${op.name}.${k} is ${t}, got ${describe(attrs[k])}`);
    }
    for (const v of args) {
      if (v.ir !== this.ir) throw new TkError(`${v.ref} is a ${v.ir.name} value: a ${this.ir.name} builder cannot use it`);
      if (v.fn !== this.fn)
        throw new TkError(`${v.ref} (${v.kind}) belongs to another ${v.fn.expr ? 'builder' : `function, ${v.fn.name}`}`);
      if (v._erased) throw new TkError(`${v.ref} (${v.kind}) was erased`);
    }
    const id = this._id;
    this._id = undefined;
    return this.fn._create(op, args, attrs, {
      block: this._cur,
      before: this._before,
      origin: this._origin,
      by: this._by,
      loc: this._loc,
      id,
      ...extra,
    });
  }
}

/** A builder: its methods are the IR's op names (opsProto); with checks on, it is a proxy that turns any other name into
 * an error listing the ops. */
export function makeBuilder<S extends Shape>(
  ir: IR<S>,
  fn: Fn<S>,
  block: Block<S> | null,
  o: { before?: Value<any> | null; origin?: unknown[]; by?: string | null; loc?: Loc | null },
): BuilderOf<S> {
  const raw = Object.create(ir.builderProto);
  Object.assign(raw, {
    ir,
    fn,
    self: null,
    _cur: block,
    _before: o.before ?? null,
    _origin: o.origin ?? [],
    _by: o.by ?? null,
    _loc: o.loc ?? null,
    _id: undefined,
  });
  if (!checks()) {
    raw.self = raw;
    return raw;
  }
  const p = new Proxy(raw, {
    get(t, k, r) {
      if (typeof k === 'symbol' || k in t) return Reflect.get(t, k, r);
      if (PROBES.has(k)) return undefined;
      throw new TypeError(
        `${ir.name} has no op '${k}'${didYouMean(k, [...ir.opNames, ...memberNames(t)])} (ops: ${ir.opNames.join(', ')})`,
      );
    },
  });
  raw.self = p;
  return p;
}

// ------------------------------------------------------------------ passes, analyses, provenance
/** run anything with applyTo(target) on a module, a function or an expression graph */
export function applyPass(pass: Applicable, target: Module<any> | Fn<any>): unknown {
  if (!pass || typeof pass.applyTo !== 'function')
    throw new TypeError(`apply(…) takes a pass (tk.pass, tk.seq, a lowering, …), got ${describe(pass)}`);
  return pass.applyTo(target);
}

/**
 * with checks on, an analysis result that throws once its function has changed (Map, Set and arrays keep working); its
 * methods check again when called, so one taken out before a change (const { dominates } = …) throws after it too
 */
function guard<T>(res: T, check: () => void): T {
  if (!checks() || res === null || (typeof res !== 'object' && typeof res !== 'function')) return res;
  return new Proxy(res as T & object, {
    get(t, k) {
      check();
      const v = Reflect.get(t, k, t);
      return typeof v === 'function'
        ? (...a: unknown[]) => {
            check();
            return Reflect.apply(v, t, a);
          }
        : v;
    },
    apply(t, self, a) {
      check();
      return Reflect.apply(t as (...x: unknown[]) => unknown, self, a);
    },
  });
}

/** the chain of values (and the source) a value came from, newest first; clones are the same entity */
export function trace(v: Value<any>): Trace {
  const rows: TraceRow[] = [];
  const seen = new Set<Value<any>>();
  let cur: Value<any> | null = v;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const text = String(cur);
    let events = [...cur._history];
    let base: Value<any> = cur;
    while (base._cloneOf) {
      base = base._cloneOf;
      seen.add(base);
      events = [...base._history, ...events];
    }
    const how: string[] = [];
    for (const e of events) {
      // building is the default; being replaced or erased is what the row above already shows
      if (e.by === 'build' || e.what === 'erased' || e.what.startsWith('replaced by')) continue;
      const s = e.what === 'created' ? e.by : `${e.by}: ${e.what}`;
      if (how[how.length - 1] !== s) how.push(s);
    }
    rows.push({ ir: cur.ir.name, text, how: how.join('; ') });
    if (!base._origin.length && base.loc) rows.push({ ir: 'source', text: base.loc.text, how: base.loc.where });
    cur = (base._origin[0] as Value<any> | undefined) ?? null;
  }
  return traceOf(rows);
}

export function traceOf(rows: TraceRow[]): Trace {
  const w = Math.max(...rows.map(r => r.text.length));
  const text = rows.map(r => `${r.ir.padEnd(7)} ${r.text.padEnd(w)}   ${r.how}`.trimEnd()).join('\n');
  return {
    rows,
    toString: () => text,
    print() {
      print(text);
      return this;
    },
  };
}
