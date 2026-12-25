// IR definitions, fragments and operation signatures.
import { Value } from './value.ts';
import { ATTR_TYPES, baseType, isPlain } from './attributes.ts';
import { Fn, Module } from './function.ts';
import { makeBuilder } from './cursor.ts';
import { Builder } from './builder.ts';
import type { AttrDecl, BaseShape, BuilderOf, FragShape, OpDef, OpNames, OpSpec, NoReservedAttrs, Shape, WithFragments, WithMembers, WithOp } from './types.ts';
import { Collection } from './collection.ts';
import { Documented } from './docs.ts';
import { TkError, strict, didYouMean, describe } from './diag.ts';

const RESERVED = new Set([
  'id',
  'op',
  'args',
  'attrs',
  'uses',
  'block',
  'fn',
  'targets',
  'regions',
  'incomingBlocks',
  'edgeArgc',
  'name',
  'loc',
  'params',
]);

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
  describe() {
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
  declare private readonly registry: Map<string, Op>;
  declare private readonly operations: Collection<string, Op>;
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
    this.registry = new Map();
    this.operations = new Collection(`${name} has no op`, this.registry, op => op.name);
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
  /** define an op: { args: count | '*', attrs: { name: type }, eval(args, attrs, ctx, value, bodies), effect, terminator, … } */
  op<const N extends string, const A extends AttrDecl = {}, const C extends number | '*' = 0, R = undefined>(
    name: N,
    spec: OpSpec<A, C, true> & { attrs?: NoReservedAttrs<A>; regions?: R } = {},
  ): IR<WithOp<S, N, { args: C; attrs: A; regions: R extends (...a: any[]) => any ? true : false }>> {
    if (typeof name !== 'string' || !/^[A-Za-z_][\w.]*$/.test(name))
      throw new TypeError(`op name ${describe(name)} is not an identifier`);
    if (name in Builder.prototype)
      throw new TypeError(`op name '${name}' is a method of the builder, so b.${name}(…) would not make this op: choose another name`);
    if (this.registry.has(name)) throw new TypeError(`${this.name} already has op '${name}': use .extend('${name}', { … })`);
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
      // an attribute named `type` is the value's type
      if (a !== 'type' && (a in Value.prototype || RESERVED.has(a)))
        throw new TypeError(`op ${name}: attr '${a}' would hide the value member '${a}'`);
    }
    if (spec.eval !== undefined && typeof spec.eval !== 'function')
      throw new TypeError(`op ${name}: eval is a function (args, attrs, ctx, v) => value, got ${describe(spec.eval)}`);
    const op = new Op(this, name, spec);
    this.registry.set(name, op);
    if (name !== 'param' && !(name in Builder.prototype))
      this.opsProto[name] = function (this: Builder<any>, ...a: unknown[]) {
        return this._make(op, a);
      };
    // its value, and in a typed IR its type as a second attribute
    const typed = op.attrNames.length === 2 && op.attrNames[1] === 'type';
    if (!this.constOp && (spec.constant || name === 'const') && args === 0 && (op.attrNames.length === 1 || typed))
      this.constOp = op;
  }
  ops(): Collection<string, Op> { return this.operations; }
  complete(prefix = '') {
    return this.ops().filter(op => op.name !== 'param' && op.name.startsWith(prefix)).describe();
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
      const op = this.ops().get(n);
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
      const r = f(x.args.map(go), x.attrs as any, ctx, x as any, []);
      memo.set(x, r);
      return r;
    };
    return go(v);
  }
}
