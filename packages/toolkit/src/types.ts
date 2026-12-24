// types.ts — the types an IR carries. An IR's type is a Shape: its ops (each with its argument count and attribute
// types), the members its fragments add to every value, and the members they add to its builders. tk.ir(…).op(…) and
// .use(…) grow the shape as they define the IR, so a builder of that IR has one typed method per op, and a value
// narrowed with v.is('const') has the op's attributes as typed fields. Nothing here exists at run time.

import type { Block, Fn, Module } from './function.ts';
import type { Builder } from './builder.ts';
import type { IR } from './ir.ts';
import type { Value } from './value.ts';

// ------------------------------------------------------------------ attributes
/** The attribute types an op can declare; a trailing '?' makes the attribute optional. */
export type AttrTypeName = 'i32' | 'i12' | 'i8' | 'u8' | 'u5' | 'u16' | 'int' | 'num' | 'str' | 'bool' | 'any';
export type AttrType = AttrTypeName | `${AttrTypeName}?`;
/** An op's attributes: { name: type } */
export type AttrDecl = { readonly [name: string]: AttrType };
/**
 * Names an attribute may not take: a value's own members (an attribute becomes a field of the value, so it would hide
 * them). IR.op refuses them at run time as well.
 */
export type ReservedAttr =
  | Exclude<keyof Value<any>, 'type'>
  | 'id'
  | 'op'
  | 'args'
  | 'attrs'
  | 'uses'
  | 'block'
  | 'fn'
  | 'targets'
  | 'regions'
  | 'incomingBlocks'
  | 'edgeArgc'
  | 'name'
  | 'loc'
  | 'params';
/** attributes A, with each reserved name in it turned into an error */
export type NoReservedAttrs<A> = { readonly [K in keyof A & ReservedAttr]: `'${K & string}' is a value member: name the attribute otherwise` };

type BaseType<T> = T extends `${infer B}?` ? B : T;
/** the JavaScript type of an attribute type */
export type AttrJs<T> =
  BaseType<T> extends 'str' ? string : BaseType<T> extends 'bool' ? boolean : BaseType<T> extends 'any' ? any : number;
type OptionalKeys<A> = { [K in keyof A]-?: A[K] extends `${string}?` ? K : never }[keyof A];
type Simplify<T> = { [K in keyof T]: T[K] } & {};
/** the attribute values of an op with attributes A, as an object */
export type AttrValues<A> = Simplify<
  { -readonly [K in Exclude<keyof A, OptionalKeys<A>>]: AttrJs<A[K]> } & {
    -readonly [K in OptionalKeys<A>]?: AttrJs<A[K]>;
  }
>;

// ------------------------------------------------------------------ shapes
/** What the types know about one op: its argument count, its attributes, and members added to its values only. */
export interface OpDef {
  readonly args: number | '*';
  readonly attrs: AttrDecl;
  /** true for an op with regions: functions after its arguments and attributes build them */
  readonly regions?: boolean;
  readonly members?: object;
}
export type OpMap = { readonly [name: string]: OpDef };
/** An IR's type: its ops, and what fragments add to its values and its builders. */
export interface Shape {
  readonly ops: OpMap;
  readonly value: object;
  readonly builder: object;
}
/** The shape of a new IR: only the built-in op `param` (a function's parameter). */
export interface BaseShape {
  ops: { param: { args: 0; attrs: { index: 'int' } } };
  value: {};
  builder: {};
}
/** What a fragment adds to the IRs that use it. */
export interface FragShape {
  readonly ops: OpMap;
  readonly value: object;
  readonly builder: object;
}
export interface EmptyFragShape {
  ops: {};
  value: {};
  builder: {};
}

export type WithOp<S extends Shape, N extends string, D extends OpDef> = {
  ops: S['ops'] & { [K in N]: D };
  value: S['value'];
  builder: S['builder'];
};
export type WithFragment<S extends Shape, F extends FragShape> = {
  ops: S['ops'] & F['ops'];
  value: S['value'] & F['value'];
  builder: S['builder'] & F['builder'];
};
export type WithFragments<S extends Shape, Fs extends readonly unknown[]> = Fs extends readonly [
  infer H,
  ...infer R,
]
  ? WithFragments<H extends { readonly _shape: infer F extends FragShape } ? WithFragment<S, F> : S, R>
  : S;
/** members M added to the values of the ops K only (IR.extend(K, fragment)) */
export type WithMembers<S extends Shape, K extends PropertyKey, M extends object> = {
  ops: { [P in keyof S['ops']]: P extends K ? S['ops'][P] & { members: M } : S['ops'][P] };
  value: S['value'];
  builder: S['builder'];
};

/** the shape of an IR type */
export type ShapeOf<I> = I extends IR<infer S> ? S : never;
export type OpNames<S extends Shape> = keyof S['ops'] & string;
type DefOf<S extends Shape, K> = K extends keyof S['ops'] ? S['ops'][K] : never;
type DefAttrs<D> = D extends { attrs: infer A } ? A : {};
type DefMembers<D> = D extends { members: infer M } ? M : {};
/** the attribute values of op K of shape S */
export type AttrsOf<S extends Shape, K> = AttrValues<DefAttrs<DefOf<S, K>>>;

// ------------------------------------------------------------------ values and builders
type IsAny<T> = 0 extends 1 & T ? true : false;
/** any value of an IR of shape S (of an IR whose type is not known, S = any: a value with any members) */
export type Val<S extends Shape> = IsAny<S> extends true ? AnyValue : Value<S> & S['value'];
/** a value of op K: its attributes are typed fields (v.value), and v.attrs is typed */
export type ValOf<S extends Shape, K extends PropertyKey> =
  IsAny<S> extends true
    ? AnyValue
    : Value<S, AttrsOf<S, K>> & S['value'] & Readonly<AttrsOf<S, K>> & DefMembers<DefOf<S, K>> & { readonly kind: K };

type Tuple<N extends number, T, R extends T[] = []> = number extends N
  ? T[]
  : R['length'] extends N
    ? R
    : Tuple<N, T, [...R, T]>;
type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;
type AttrKeys<A> = keyof A & string;
/**
 * What follows an op's arguments in a builder call: nothing (no attributes), the attributes as an object, or a single
 * attribute's value by itself (b.const(0)). Several attributes given by position are not typed: use the object.
 */
type AttrTail<A> = [AttrKeys<A>] extends [never]
  ? []
  : [AttrKeys<A>] extends [OptionalKeys<A>]
    ? [] | [AttrValues<A>] | (true extends IsUnion<AttrKeys<A>> ? never : [AttrJs<A[AttrKeys<A>]>])
    : true extends IsUnion<AttrKeys<A>>
      ? [AttrValues<A>]
      : [AttrJs<A[AttrKeys<A>]>] | [AttrValues<A>];
/** the parameters of op definition D's builder method */
export type OpArgs<S extends Shape, D> = D extends { args: infer C; attrs: infer A; regions: true }
  ? C extends number
    ? [...Tuple<C, Val<S>>, ...AttrTail<A>, ...RegionBody<S>[]]
    : any[]
  : D extends { args: infer C; attrs: infer A }
  ? C extends number
    ? [...Tuple<C, Val<S>>, ...AttrTail<A>]
    : [...Val<S>[], ...AttrTail<A>]
  : never;
/** builds a region: gets a builder in it and its parameters, returns what it yields */
export type RegionBody<S extends Shape> = (b: BuilderOf<S>, ...params: Val<S>[]) => Value<S> | Value<S>[] | void;
type OpMethods<S extends Shape> = {
  [K in Exclude<OpNames<S>, 'param'>]: (...a: OpArgs<S, S['ops'][K]>) => ValOf<S, K>;
};
/**
 * A builder of an IR of shape S: the builder's own members (at, block, loc, …), one method per op, and the fragments'
 * builder members, which replace op methods of the same name (as they do at run time).
 */
export type BuilderOf<S extends Shape> =
  IsAny<S> extends true
    ? AnyBuilder
    : Builder<S> & Omit<OpMethods<S>, keyof S['builder'] | keyof Builder<S>> & S['builder'];

// ------------------------------------------------------------------ the types of an IR value
/** the values of an IR: `type V = ValueOf<typeof Mini>` */
export type ValueOf<I> = Val<ShapeOf<I>>;
/** the values of one op of an IR: `ValueOfOp<typeof Mini, 'const'>` */
export type ValueOfOp<I, K extends OpNames<ShapeOf<I>>> = ValOf<ShapeOf<I>, K>;
export type BuilderOfIR<I> = BuilderOf<ShapeOf<I>>;
export type ModuleOf<I> = Module<ShapeOf<I>>;
export type FnOf<I> = Fn<ShapeOf<I>>;
export type BlockOf<I> = Block<ShapeOf<I>>;

/** any value of any IR (what a pass that works on every IR sees) */
export type AnyValue = Value<any> & { [member: string]: any };
/** any builder of any IR */
export type AnyBuilder = Builder<any> & { [member: string]: any };

// ------------------------------------------------------------------ op specs
/** An edge: a target block and the values passed to its parameters (tk.frag.edges). */
export interface Edge<S extends Shape = any> {
  block: Block<S>;
  args: Val<S>[];
}
/** what a terminator's control lambda returns: the next block, an edge index (tk.frag.edges), or { ret } */
export type Control = Block<any> | number | { ret: unknown } | null | undefined;

/** An op's definition: IR.op(name, spec). Fields beyond these are kept (IR.extend adds such fields, as `cost`). */
export interface OpSpec<A extends AttrDecl = AttrDecl, C extends number | '*' = number | '*', Declaring extends boolean = false> {
  /** the number of arguments, or '*' for any number (default 0) */
  args?: C;
  /** the attributes and their types */
  attrs?: A;
  /** the op's meaning: its result from its arguments' values and its attributes (fold and run use it) */
  eval?: (args: any[], attrs: AttrValues<A>, ctx: any, ...extra: Declaring extends true
    ? [value: AnyValue, bodies: ((...params: any[]) => any[])[]]
    : [value?: any, bodies?: ((...params: any[]) => any[])[]]) => any;
  /**
   * the op owns regions (tk.frag.regions): for each one, the types of its parameters. eval gets each region as a
   * function that runs it once and gives what it yields, as often as the op's meaning needs.
   */
  regions?: (args: AnyValue[], attrs: AttrValues<A>) => unknown[][];
  /** the type of the result, or how to find it for a value; it may throw for arguments that do not fit together */
  type?: string | ((v: AnyValue) => unknown);
  /** false: std.hoist leaves the op where it is, because it may only be computed where the program says so */
  speculate?: boolean;
  /** the result depends on something besides the arguments, such as memory: std.fold leaves the op alone */
  ambient?: boolean;
  /** true if the regions of this value run at least once whenever the value is computed (std.hoist asks) */
  runs?: (v: AnyValue) => boolean;
  /** a terminator's meaning: where control goes */
  control?: (args: any[], targets: Block<any>[], ctx: any, v: AnyValue) => Control;
  terminator?: boolean;
  /** a side effect: the value is not pure (dce keeps it, licm does not move it) */
  effect?: string | boolean;
  /** the effect is on the object this argument names (a register, a local slot), and matters only while that object does (sweep) */
  into?: number;
  /** swapping the two arguments changes nothing: a rule's pattern matches both orders, and cse finds both */
  commutative?: boolean;
  /** whether a value defines a result (default: not a terminator) */
  result?: boolean | ((attrs: AttrValues<A>) => boolean);
  /** the op is the IR's constant (fold makes constants with it) */
  constant?: boolean;
  /** how a value prints after '=' (or the whole line, without a result) */
  format?: (v: AnyValue) => string;
  /** an assembly template (tk.frag.machine, tk.std.asm) */
  asm?: string | string[];
  [field: string]: unknown;
}

// ------------------------------------------------------------------ analyses
/** anything Fn.get takes: tk.analysis(…), or a function of a function */
export type AnalysisLike = { readonly compute: (fn: any) => unknown } | ((fn: any) => unknown);
/** the result of an analysis */
export type ResultOf<A> = A extends { readonly compute: (fn: any) => infer R }
  ? R
  : A extends (fn: any) => infer R
    ? R
    : never;
/** the results a pass asked for with .needs({ … }) */
export type Results<N> = { readonly [K in keyof N]: ResultOf<N[K]> };

/** anything apply() takes: a pass, a combinator, … */
export interface Applicable {
  readonly name: string;
  applyTo(target: any): unknown;
}

// ------------------------------------------------------------------ provenance
export interface TraceRow {
  ir: string;
  text: string;
  how: string;
}
export interface Trace {
  rows: TraceRow[];
  toString(): string;
  print(): Trace;
}
