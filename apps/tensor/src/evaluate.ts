// evaluate.ts — the meaning of a Tix function: its result tensor, computed in f32 (every input, literal and operation
// rounded to binary32) or in f64, and optionally with a running error bound per element (num.ts). The f32 evaluation is
// the oracle the CUDA lowering is compared to bit for bit; the bounded f64 evaluation is what a pass that changes
// rounding is compared to.
//
// The scalar operators' meanings are the `eval` lambdas of the Tix ops (ir.ts), called through `v.spec.eval` with a
// context that rounds; the walk over loops, reductions and reads is here, because a toolkit `eval` receives its
// arguments evaluated once, and a reduction's body must be evaluated at every point of its axes.
import { plain, value } from './affine.ts';
import { constantBound, fmaBound, fmaF32, fusedSumBound, maximum, opBound, sumBound, type BoundOp } from './num.ts';
import { extentWidth, loadName, metaOf, statements, symOf, type Axis, type EvalCtx, type TixFn } from './ir.ts';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';

export interface BufferValue {
  shape: number[];
  data: Float32Array | Float64Array;
  /** per element, the running error bound of a tracked evaluation */
  bound?: Float64Array;
}
export type Inputs = Record<string, { shape: number[]; data: ArrayLike<number> }>;
export type Precision = 'f32' | 'f64';
export const size = (shape: number[]) => shape.reduce((a, b) => a * b, 1);

/** Thrown by a sampling evaluation that leaves the sample's limits (the case generator skips such a case). */
export class OutsideSample extends Error {}

export function evaluate(fn: TixFn, inputs: Inputs, precision: Precision = 'f32', sampling = false, track = false): BufferValue {
  const ArrayType = precision === 'f32' ? Float32Array : Float64Array;
  const round = precision === 'f32' ? Math.fround : (x: number) => x;
  const ctx: EvalCtx = { round };
  const shapes = new Map<string, number>(),
    indices = new Map<string, number>(),
    tensors = new Map<string, BufferValue>();
  let work = 0,
    err = 0;
  const tick = () => {
    if (sampling && ++work > 1e6) throw new OutsideSample('Sample work limit');
  };
  for (const p of metaOf(fn).params) {
    const input = inputs[p.name];
    if (!input) throw Error('Missing input ' + p.name);
    p.shape.forEach((a, i) => {
      const n = plain(a);
      if (n) shapes.set(n, input.shape[i]);
    });
    tensors.set(p.name, { shape: input.shape, data: ArrayType.from(input.data) });
  }
  function loop(axes: Axis[], i: number, body: () => void) {
    if (i === axes.length) return body();
    const { id, extent } = axes[i],
      dim = value(extent.dim, shapes);
    const w = extentWidth(extent);
    const n =
      extent.kind === 'blocks'
        ? Math[extent.rounding](dim / w)
        : extent.kind === 'tail'
          ? Math.min(w, dim - w * indices.get(extent.block)!)
          : dim;
    for (let j = 0; j < n; j++) {
      tick();
      indices.set(id, j);
      loop(axes, i + 1, body);
    }
  }
  function scalar(e: AnyValue): number {
    tick();
    switch (e.kind) {
      case 'lit': {
        const c = Number(e.attrs.text);
        if (track) err = constantBound(c);
        return e.spec.eval!([], e.attrs, ctx);
      }
      case 'dim': {
        const c = shapes.get(e.attrs.symbol)!;
        if (track) err = constantBound(c);
        return round(c);
      }
      case 'load': {
        const t = tensors.get(loadName(e))!;
        let offset = 0;
        const at = e.attrs.indices as Parameters<typeof value>[0][];
        for (let i = 0; i < at.length; i++) {
          const ix = value(at[i], indices);
          if (sampling && (ix < 0 || ix >= t.shape[i])) throw new OutsideSample('Sample outside address domain');
          offset = offset * t.shape[i] + ix;
        }
        if (track) err = t.bound ? (t.bound[offset] ?? Infinity) : 0;
        return t.data[offset];
      }
      case 'fma': {
        const x = scalar(e.arg(0)),
          ex = err;
        const y = scalar(e.arg(1)),
          ey = err;
        const z = scalar(e.arg(2)),
          ez = err;
        const r = precision === 'f32' ? fmaF32(x, y, z) : x * y + z;
        if (track) err = fmaBound(x, ex, y, ey, z, ez, r);
        return r;
      }
      case 'reduce.sum':
      case 'reduce.max':
        return reduce(e);
    }
    // a scalar operator: its own eval lambda, with this precision's rounding
    if (!track) return e.spec.eval!(e.args.map(scalar), e.attrs, ctx);
    const a = scalar(e.arg(0)),
      ea = err;
    const two = e.args.length === 2;
    const b = two ? scalar(e.arg(1)) : 0,
      eb = two ? err : 0;
    const y = e.spec.eval!(two ? [a, b] : [a], e.attrs, ctx);
    err = opBound(symOf(e) as BoundOp, a, ea, b, eb, y);
    return y;
  }
  function reduce(e: AnyValue): number {
    const sum = e.kind === 'reduce.sum';
    let acc = sum ? 0 : -Infinity;
    let n = 0,
      magnitudes = 0,
      errors = 0,
      largest = 0;
    // a fused sum adds each product exactly and rounds once per step (in f64, as unfused)
    const product = e.attrs.fused ? e.arg(0).args : undefined;
    loop(e.attrs.axes, 0, () => {
      if (product) {
        tick();
        const x = scalar(product[0]),
          ex = err;
        const y = scalar(product[1]),
          ey = err;
        if (track) {
          const p = Math.abs(x) * ey + Math.abs(y) * ex + ex * ey;
          n++;
          magnitudes += Math.abs(x * y) + p;
          errors += p;
        }
        acc = precision === 'f32' ? fmaF32(x, y, acc) : acc + x * y;
        return;
      }
      const x = scalar(e.arg(0));
      if (track) {
        n++;
        magnitudes += Math.abs(x) + err;
        errors += err;
        largest = Math.max(largest, err);
      }
      acc = round(sum ? acc + x : maximum(acc, x));
    });
    if (track)
      err = product
        ? fusedSumBound(n, magnitudes, errors)
        : sum
          ? sumBound(n, magnitudes, errors)
          : n && largest === largest
            ? largest
            : Infinity;
    return acc;
  }
  for (const s of statements(fn)) {
    const shape = s.shape.map(a => value(a, shapes));
    if (sampling && (shape.some(n => n < 0) || size(shape) > 4096)) throw new OutsideSample('Sample shape limit');
    const data = new ArrayType(size(shape));
    const bound = track ? new Float64Array(data.length) : undefined;
    let offset = 0;
    loop(s.axes, 0, () => {
      const y = scalar(s.expr);
      if (bound) bound[offset] = err;
      data[offset++] = y;
    });
    tensors.set(s.name, bound ? { shape, data, bound } : { shape, data });
  }
  const result = tensors.get(metaOf(fn).result)!;
  return track && !result.bound ? { ...result, bound: new Float64Array(result.data.length) } : result;
}
/** The f64 value with, per element, the bound every f32 evaluation of it (sums in any order) stays within. */
export function evaluateBounded(fn: TixFn, inputs: Inputs, sampling = false): BufferValue & { bound: Float64Array } {
  return evaluate(fn, inputs, 'f64', sampling, true) as BufferValue & { bound: Float64Array };
}
