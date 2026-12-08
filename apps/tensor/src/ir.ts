// ir.ts — Tix as a toolkit IR.
//
// A Tix function is a toolkit function with one block. Its parameters are the input tensors; each statement
// `y[i,j] = e` is a `define` value whose one argument is the root of its expression, built just before it; `ret` returns
// the result tensor. An expression is a tree of values: `lit`, `dim` (a shape symbol as a value), `load` (whose one
// argument is the tensor read: a parameter or an earlier `define`; its indices are affine forms over the index
// variables), the scalar operators, and the reductions `reduce.sum` and `reduce.max`, whose one argument is their body
// and whose `axes` bind index variables over it.
//
// Two things the toolkit has no notion of shape this IR. A reduction binds variables over its body, and the toolkit
// has no regions: the body is the subtree under the reduction, and its values come before it in the block, which is
// not the order they are evaluated in (the body runs once per point of the axes). And an op's `eval` is call by value:
// it receives its arguments already evaluated, once. So `IR.eval` and `mod.run` cannot run Tix; evaluate.ts walks the
// trees itself and calls the scalar ops' `eval` lambdas, which hold their f32 or f64 meaning (rounding through the
// context). The ops carry their other meanings as spec fields of their own: `sym` (the Tix operator), `cuda` (the
// CUDA expression template the emitter prints) and `prec` (the source printer's precedence).
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, FnOf, ModuleOf, ValueOf, ValueOfBuilder } from '@go-go-golems/compiler-toolkit';
import { substitute, type Affine } from './affine.ts';
import { maximum, minimum } from './num.ts';

export type Extent =
  | { kind: 'dim'; dim: Affine }
  | { kind: 'blocks'; dim: Affine; rounding: 'ceil' | 'floor'; width?: number }
  | { kind: 'tail'; dim: Affine; block: string; width?: number };
export interface Axis {
  id: string;
  extent: Extent;
}
/** The default split width: a `blocks` or `tail` extent without its own `width` splits by this. */
export const defaultWidth = 4;
/** The width a split extent splits by, its own or the default. */
export function extentWidth(extent: Extent): number {
  return extent.kind === 'dim' ? 1 : (extent.width ?? defaultWidth);
}

/** What the scalar ops' `eval` lambdas read: the rounding of the precision being evaluated. */
export interface EvalCtx {
  round: (x: number) => number;
}
export type Sym = '+' | '-' | '*' | '/' | 'neg' | 'exp' | 'log' | 'sqrt' | 'tanh' | 'max' | 'min' | 'fma';

const binary = (sym: Sym, prec: number, cuda: string, f: (a: number, b: number) => number) => ({
  args: 2 as const,
  sym,
  prec,
  cuda,
  eval: ([a, b]: number[], _: unknown, ctx: EvalCtx) => ctx.round(f(a, b)),
});
const unary = (sym: Sym, cuda: string, f: (a: number) => number) => ({
  args: 1 as const,
  sym,
  prec: 3,
  cuda,
  eval: ([a]: number[], _: unknown, ctx: EvalCtx) => ctx.round(f(a)),
});
const transcendental = (name: 'exp' | 'log' | 'tanh') =>
  unary(name, `__double2float_rn(${name}(static_cast<double>({0})))`, Math[name]);

const fmtAxes = (axes: Axis[]) => axes.map(a => `${a.id} < ${extentText(a.extent)}`).join(', ');
const fmtIndices = (indices: Affine[]) => indices.map(affineText).join(', ');

/**
 * The builder method every pass that substitutes indices uses: a copy of an expression tree, built here, with each
 * index variable `subst` names replaced by its form in every load (the workbench's `replaceIndices`, which rebuilt
 * JSON trees). A copy is built children first, in the order the parser builds.
 */
export const copying = tk.fragment('tix.copy').builder({
  copyExpr<T>(this: T, e: AnyValue, subst: ReadonlyMap<string, Affine>): ValueOfBuilder<T> {
    const b = this as any;
    const copy = (x: AnyValue): AnyValue => {
      switch (x.kind) {
        case 'load':
          return b.load(x.arg(0), { indices: (x.attrs.indices as Affine[]).map(a => substitute(a, subst)) });
        case 'lit':
          return b.lit(x.attrs.text);
        case 'dim':
          return b.dim(x.attrs.symbol);
        case 'reduce.sum':
        case 'reduce.max':
          return b[x.kind](copy(x.arg(0)), { ...x.attrs });
        default:
          return b[x.kind](...x.args.map(copy));
      }
    };
    return copy(e) as ValueOfBuilder<T>;
  },
});

/** The Tix IR. */
export const Tix = tk
  .ir('tix')
  .use(tk.frag.cfg, copying)
  .op('lit', { attrs: { text: 'str' }, eval: (_, { text }, ctx: EvalCtx) => ctx.round(Number(text)), format: v => `lit ${v.attrs.text}` })
  .op('dim', { attrs: { symbol: 'str' }, format: v => `dim ${v.attrs.symbol}` })
  .op('load', {
    args: 1,
    attrs: { indices: 'any' },
    format: v => `load ${v.arg(0).ref}[${fmtIndices(v.attrs.indices)}]`,
  })
  .op('add', binary('+', 1, '__fadd_rn({0}, {1})', (a, b) => a + b))
  .op('sub', binary('-', 1, '__fsub_rn({0}, {1})', (a, b) => a - b))
  .op('mul', binary('*', 2, '__fmul_rn({0}, {1})', (a, b) => a * b))
  .op('div', binary('/', 2, '__fdiv_rn({0}, {1})', (a, b) => a / b))
  .op('max', binary('max', 3, 'minmax({0}, {1}, true)', maximum))
  .op('min', binary('min', 3, 'minmax({0}, {1}, false)', minimum))
  .op('neg', unary('neg', '-({0})', a => -a))
  .op('sqrt', unary('sqrt', '__fsqrt_rn({0})', Math.sqrt))
  .op('exp', transcendental('exp'))
  .op('log', transcendental('log'))
  .op('tanh', transcendental('tanh'))
  // `x * y + z` rounded once (the `contract` pass introduces it); evaluate.ts gives it its binary32 meaning
  .op('fma', { args: 3, sym: 'fma', prec: 3, cuda: '__fmaf_rn({0}, {1}, {2})' })
  .op('reduce.sum', {
    args: 1,
    attrs: { axes: 'any', fused: 'bool?' },
    format: v => `reduce.sum${v.attrs.fused ? '.fused' : ''}(${fmtAxes(v.attrs.axes)}) ${v.arg(0).ref}`,
  })
  .op('reduce.max', {
    args: 1,
    attrs: { axes: 'any' },
    format: v => `reduce.max(${fmtAxes(v.attrs.axes)}) ${v.arg(0).ref}`,
  })
  .op('define', {
    args: 1,
    effect: 'write',
    attrs: { tensor: 'str', axes: 'any', shape: 'any' },
    format: v => `define ${v.attrs.tensor}[${fmtAxes(v.attrs.axes)}] = ${v.arg(0).ref}`,
  });

export type TixIR = typeof Tix;
export type TixValue = ValueOf<TixIR>;
export type TixFn = FnOf<TixIR>;
export type TixModule = ModuleOf<TixIR>;

/** A tensor: a parameter or a statement's result. */
export interface Tensor {
  name: string;
  shape: Affine[];
}
/** What `fn.meta` holds for a Tix function. */
export interface TixMeta {
  params: Tensor[];
  result: string;
  shape: Affine[];
}
export const metaOf = (fn: TixFn) => fn.meta as TixMeta;

/** A statement, as the analyses read it: its define, its tensor name, axes, shape and expression root. */
export interface Statement extends Tensor {
  axes: Axis[];
  expr: TixValue;
  def: TixValue;
}

// ---- reading expressions ----

export const isReduce = (e: AnyValue) => e.kind === 'reduce.sum' || e.kind === 'reduce.max';
export const reduceOp = (e: AnyValue): 'sum' | 'max' => (e.kind === 'reduce.sum' ? 'sum' : 'max');
/** Scalar operators: everything with a `sym`. */
export const isScalar = (e: AnyValue) => typeof e.spec.sym === 'string';
export const symOf = (e: AnyValue) => e.spec.sym as Sym;
/** The name of a tensor value: a parameter's name, or the tensor a define defines. */
export const tensorName = (t: AnyValue): string => (t.kind === 'define' ? t.attrs.tensor : t.name!);
/** The tensor a load reads. */
export const loadName = (e: AnyValue): string => tensorName(e.arg(0));
/** The children of an expression: a scalar op's arguments, a reduction's body; a load's tensor is not a child. */
export function children(e: AnyValue): AnyValue[] {
  if (isReduce(e) || e.kind === 'define') return [e.arg(0)];
  return isScalar(e) ? e.args : [];
}
/** Preorder over an expression tree, as the workbench's `visit`. */
export function visit(e: AnyValue, f: (e: AnyValue) => void): void {
  f(e);
  for (const c of children(e)) visit(c, f);
}
/** The loads of an expression, in preorder. */
export function loadsOf(e: AnyValue): AnyValue[] {
  const out: AnyValue[] = [];
  visit(e, x => {
    if (x.kind === 'load') out.push(x);
  });
  return out;
}
/** Every reduction of an expression, in preorder. */
export function reductions(e: AnyValue): AnyValue[] {
  const out: AnyValue[] = [];
  visit(e, x => {
    if (isReduce(x)) out.push(x);
  });
  return out;
}
/** The reductions of `e` that are not inside another reduction, in preorder. */
export function outerReductions(e: AnyValue): AnyValue[] {
  if (isReduce(e)) return [e];
  return isScalar(e) ? e.args.flatMap(outerReductions) : [];
}

/** A function's statements, in order: an analysis, cached until the function changes. */
export const statementsOf = tk.analysis('tix.statements', (fn: TixFn): Statement[] =>
  fn.values('define').map(def => ({
    name: def.attrs.tensor,
    shape: def.attrs.shape,
    axes: def.attrs.axes,
    expr: def.arg(0),
    def,
  })),
);
export const statements = (fn: TixFn) => fn.get(statementsOf);
export const paramsOf = (fn: TixFn) => metaOf(fn).params;


// ---- printing ----

export function affineText(a: Affine): string {
  const parts: string[] = [];
  for (const [n, k] of a.terms) {
    const t = k === 1 ? n : k === -1 ? `-${n}` : `${k}*${n}`;
    parts.push(parts.length && !t.startsWith('-') ? `+ ${t}` : parts.length ? `- ${t.slice(1)}` : t);
  }
  if (a.constant || !parts.length)
    parts.push(parts.length ? (a.constant < 0 ? `- ${-a.constant}` : `+ ${a.constant}`) : String(a.constant));
  return parts.join(' ');
}
export function extentText(e: Extent): string {
  const d = affineText(e.dim);
  if (e.kind === 'dim') return d;
  if (e.kind === 'blocks') return `${e.rounding}(${d} / ${extentWidth(e)})`;
  return `min(${extentWidth(e)}, ${d} - ${extentWidth(e)}*${e.block})`;
}

/** An expression in Tix's own notation, with the axes' ids as the index names. */
export function exprText(e: AnyValue, outer = 0): string {
  const paren = (s: string, p: number) => (p < outer ? `(${s})` : s);
  switch (e.kind) {
    case 'lit':
      return e.attrs.text;
    case 'dim':
      return e.attrs.symbol;
    case 'load':
      return `${loadName(e)}[${fmtIndices(e.attrs.indices)}]`;
    case 'reduce.sum':
    case 'reduce.max': {
      const axes = (e.attrs.axes as Axis[]).map(a => (a.extent.kind === 'dim' ? a.id : `${a.id} < ${extentText(a.extent)}`));
      const head = `${reduceOp(e)}${e.attrs.fused ? '.fused' : ''}(${axes.join(', ')})`;
      return paren(`${head} ${exprText(e.arg(0), 1)}`, 1);
    }
  }
  const sym = symOf(e);
  const prec = e.spec.prec as number;
  if (prec === 3) return `${sym === 'neg' ? '-' : sym}(${e.args.map(a => exprText(a)).join(', ')})`;
  return paren(`${exprText(e.arg(0), prec)} ${sym} ${exprText(e.arg(1), prec + 1)}`, prec);
}
/** A function in Tix's notation (after passes, reductions may carry split extents and fused marks). */
export function fnText(fn: TixFn): string {
  const m = metaOf(fn);
  const shape = (s: Affine[]) => `f32[${s.map(affineText).join(', ')}]`;
  const lines = [`fn ${fn.name}(${m.params.map(p => `${p.name}: ${shape(p.shape)}`).join(', ')}): ${shape(m.shape)} {`];
  for (const s of statements(fn))
    lines.push(`  ${s.name}[${s.axes.map(a => a.id).join(', ')}]: ${shape(s.shape)} = ${exprText(s.expr)};`);
  lines.push(`  return ${m.result};`, '}');
  return lines.join('\n');
}
export const moduleText = (mod: TixModule) => mod.fns.map(fnText).join('\n');

// ---- the workbench's JSON form, for comparing with its outputs ----

/** An expression as the workbench's model writes it (same keys, same order). */
export function exprModel(e: AnyValue): unknown {
  switch (e.kind) {
    case 'lit':
      return { kind: 'literal', text: e.attrs.text };
    case 'dim':
      return { kind: 'shape', name: e.attrs.symbol };
    case 'load':
      return { kind: 'load', name: loadName(e), indices: e.attrs.indices };
    case 'reduce.sum':
    case 'reduce.max':
      return {
        kind: 'reduce',
        op: reduceOp(e),
        axes: e.attrs.axes,
        body: exprModel(e.arg(0)),
        ...(e.attrs.fused ? { fused: true } : {}),
      };
  }
  return { kind: 'op', op: symOf(e), args: e.args.map(exprModel) };
}
/** A module as the workbench's `Module` JSON. */
export function moduleModel(mod: TixModule): unknown {
  return {
    functions: mod.fns.map(fn => {
      const m = metaOf(fn);
      return {
        name: fn.name,
        params: m.params,
        statements: statements(fn).map(s => ({ name: s.name, shape: s.shape, axes: s.axes, expr: exprModel(s.expr) })),
        result: m.result,
        shape: m.shape,
      };
    }),
  };
}
