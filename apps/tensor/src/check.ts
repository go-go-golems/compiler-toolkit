// check.ts — how a result is judged, as plain functions (the workbench's src/tensor/contract.ts and the compare of
// cuda-contract.ts, without its evidence objects):
//   - `cases`: the sample inputs of a function: every shape symbol 1, 3, 4, 7, all different, all 0, and each 0 with
//     the others 3, each with a signed, a positive, a half-ulp stream (and an all-zero one for exact checks);
//   - a pass that keeps the meaning exactly (`inline`, `split-max`) must give the origin's f32 result bit for bit;
//   - a pass that changes rounding (`split-sum`, `split-k`, `contract`) is judged by a tolerance rule: `fixed`
//     (|a - b| <= 2e-6 + 2e-5|a|, against the origin's f64 result) or `running` (|a - b| <= e, the element's running
//     error bound, which holds for every f32 evaluation of the origin with its sums in any order);
//   - the CUDA unit must give the f32 meaning of the function it lowers bit for bit, NaN compared as a class, in
//     every mode of its launch rules (`modesOf`).
import { plain, value } from './affine.ts';
import type { CudaKernel } from './cuda.ts';
import { evaluate, OutsideSample, size, type BufferValue } from './evaluate.ts';
import { metaOf, type TixFn } from './ir.ts';

export type Relation = 'exact' | 'tolerance';
export type ToleranceRule = 'fixed' | 'running';
export type Tensors = Record<string, { shape: number[]; data: Float32Array }>;
export interface Sample {
  fn: string;
  shapeValues: number[];
  stream: string;
  inputs: Tensors;
  reference: BufferValue;
}

/** The workbench's seeded generator (mulberry32), so the cases are the same numbers. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const seed = 20;
const half = [1, 0, 0, 0, 2 ** -24, 2 ** -24, 2 ** -24];

/**
 * The sample cases of `fn`, with the reference result: the f32 meaning of `baseline` (for an exact check, and for
 * CUDA), or the f64 meaning of `fn` (for a tolerance check; `fn` is then the origin), with its running bound under
 * the running rule. A case whose evaluation leaves the sampling limits is skipped, as is (under `fixed`) one whose
 * reference is not finite.
 */
export function cases(
  fn: TixFn,
  baseline: TixFn,
  relation: Relation,
  random: () => number,
  cuda = false,
  rule: ToleranceRule = 'fixed',
): Sample[] {
  const running = relation === 'tolerance' && !cuda && rule === 'running';
  const params = metaOf(fn).params;
  const symbols = [...new Set(params.flatMap(p => p.shape.map(plain).filter((n): n is string => !!n)))].sort();
  const seen = new Set<string>(),
    out: Sample[] = [];
  const distinct = [3, 5, 7, 2, 6, 4, 9, 8, 10, 11];
  const assignments = [1, 3, 4, 7, 'mixed'].map(n => symbols.map((_, i) => (typeof n === 'number' ? n : (distinct[i] ?? i + 3))));
  assignments.push(symbols.map(() => 0));
  for (const [zero] of symbols.entries()) assignments.push(symbols.map((_, i) => (i === zero ? 0 : 3)));
  for (const shapeValues of assignments) {
    const key = JSON.stringify(shapeValues);
    if (seen.has(key)) continue;
    seen.add(key);
    const dims = new Map(symbols.map((s, i) => [s, shapeValues[i]]));
    const shapes = params.map(p => p.shape.map(d => value(d, dims)));
    if (shapes.some(s => s.some(x => x < 0) || size(s) > 4096)) continue;
    for (const stream of ['signed', 'positive', 'half-ulp', ...(relation === 'exact' || cuda ? ['zero'] : [])]) {
      const inputs: Tensors = Object.create(null);
      params.forEach((p, j) => {
        const shape = shapes[j];
        const data = Float32Array.from({ length: size(shape) }, (_, i) => {
          switch (stream) {
            case 'signed':
              return 2 * random() - 1;
            case 'positive':
              return 0.25 + 0.75 * random();
            case 'zero':
              return i % 2 ? -0 : 0;
            default:
              return half[i % half.length];
          }
        });
        inputs[p.name] = { shape, data };
      });
      try {
        const ref = evaluate(fn, inputs, relation === 'exact' ? 'f32' : 'f64', true, running);
        if (relation === 'tolerance' && !cuda && !running && !Array.from(ref.data).every(Number.isFinite)) continue;
        out.push({
          fn: fn.name,
          shapeValues,
          stream,
          inputs,
          reference: fn === baseline ? ref : evaluate(baseline, inputs, 'f32'),
        });
      } catch (error) {
        if (!(error instanceof OutsideSample)) throw error;
      }
    }
  }
  return out;
}
/** The CUDA check's cases: the reference is the function's own f32 meaning. */
export const cudaCases = (fn: TixFn, random: () => number = seededRandom(seed)) => cases(fn, fn, 'exact', random, true);

export function coordinate(shape: number[], offset: number): number[] {
  const coord = shape.map(() => 0);
  for (let i = coord.length - 1; i >= 0; i--) {
    coord[i] = offset % shape[i];
    offset = Math.floor(offset / shape[i]);
  }
  return coord;
}

export function fixedVerdict(a: number, b: number): boolean {
  return Number.isFinite(b) && Math.abs(a - b) <= 2e-6 + 2e-5 * Math.abs(a);
}
/** `running` on one element with bound `e`: undefined when the element cannot decide (no finite claim). */
export function runningVerdict(a: number, e: number, b: number): boolean | undefined {
  if (!Number.isFinite(a)) return a === b || (a !== a && b !== b) ? true : undefined;
  if (!(e < Infinity)) return undefined;
  return Number.isFinite(b) && Math.abs(a - b) <= e;
}
export type Verdict = { ok: true } | { ok: false; reason: string };
const words = (d: Float32Array) => new Uint32Array(d.buffer, d.byteOffset, d.length);
const f32 = (d: ArrayLike<number>) => (d instanceof Float32Array ? d : Float32Array.from(d));

/** A pass's result against its reference: exact (bit for bit) or within the tolerance rule. */
export function compareMeaning(ref: BufferValue, got: BufferValue, relation: Relation): Verdict {
  if (JSON.stringify(ref.shape) !== JSON.stringify(got.shape)) return { ok: false, reason: 'Output shape differs' };
  if (relation === 'exact') {
    const a = words(f32(ref.data)),
      b = words(f32(got.data));
    // NaN as a class: JavaScript does not keep a NaN's sign and payload through stores and arithmetic (a NaN stored
    // in an intermediate tensor and the same NaN computed inline can differ in their words)
    for (let i = 0; i < a.length; i++)
      if (a[i] !== b[i] && !(Number.isNaN(ref.data[i]) && Number.isNaN(got.data[i])))
        return { ok: false, reason: `at [${coordinate(ref.shape, i)}] expected ${ref.data[i]}, got ${got.data[i]}` };
    return { ok: true };
  }
  for (let i = 0; i < ref.data.length; i++) {
    const a = ref.data[i],
      b = got.data[i];
    const ok = ref.bound ? runningVerdict(a, ref.bound[i], b) !== false : fixedVerdict(a, b);
    if (!ok)
      return {
        ok: false,
        reason: `at [${coordinate(ref.shape, i)}] expected ${a}, got ${b}, allowed ${ref.bound ? ref.bound[i] : 2e-6 + 2e-5 * Math.abs(a)}`,
      };
  }
  return { ok: true };
}

/**
 * Check a transformed function against its origin on every sample case: exactly for an exact pass, else by the
 * tolerance rule (the reference is the origin's f64 meaning, with its running bound under `running`).
 */
export function checkMeaning(origin: TixFn, candidate: TixFn, relation: Relation, rule: ToleranceRule = 'running') {
  const all = cases(origin, origin, relation, seededRandom(seed), false, rule);
  let conclusive = 0;
  for (const c of all) {
    const got = evaluate(candidate, c.inputs, 'f32');
    const verdict = compareMeaning(c.reference, got, relation);
    if (!verdict.ok) return { ok: false as const, cases: all.length, reason: `${c.stream} ${JSON.stringify(c.shapeValues)}: ${verdict.reason}` };
    if (relation === 'exact' || !c.reference.bound || c.reference.data.some((a, i) => Number.isFinite(a) && c.reference.bound![i] < Infinity))
      conclusive++;
  }
  return { ok: true as const, cases: all.length, conclusive };
}

/**
 * The CUDA unit against the f32 meaning: bit for bit, NaN as a class (the GPU and V8 produce different NaN words,
 * e.g. sqrt of -2^-149: 0x7fffffff against 0xffc00000).
 */
export function compareCuda(expected: BufferValue, got: BufferValue): Verdict {
  if (expected.shape.length !== got.shape.length || expected.shape.some((n, i) => n !== got.shape[i]))
    return { ok: false, reason: 'Output shape differs' };
  if (expected.data.length !== got.data.length) return { ok: false, reason: 'Output length differs' };
  const a = f32(expected.data),
    b = f32(got.data);
  const wa = words(a),
    wb = words(b);
  const hex = (w: number) => '0x' + w.toString(16).padStart(8, '0');
  for (let i = 0; i < a.length; i++) {
    if (wa[i] === wb[i] || (Number.isNaN(a[i]) && Number.isNaN(b[i]))) continue;
    return { ok: false, reason: `At [${coordinate(expected.shape, i)}], expected ${a[i]} (${hex(wa[i])}), got ${b[i]} (${hex(wb[i])})` };
  }
  return { ok: true };
}

/**
 * The modes a CUDA unit is run in: each contraction variant forced in turn, paired alternately with the two gate
 * sides when there is a gate; or the two gate sides; or, with neither, the program once.
 */
export interface Mode {
  gate?: 'fused' | 'unfused';
  variant?: number;
}
export function modesOf(kernels: readonly CudaKernel[]): Mode[] {
  const gates = new Set<'fused' | 'unfused'>();
  const variants = new Set<number>();
  for (const kernel of kernels)
    for (const arm of kernel.select ?? []) {
      if ('gate' in arm) gates.add(arm.gate);
      else variants.add(arm.variant);
    }
  const gateModes = [...gates];
  const variantModes = [...variants].sort((a, b) => a - b);
  return Array.from({ length: Math.max(1, gateModes.length, variantModes.length) }, (_, i) => ({
    ...(gateModes.length && { gate: gateModes[i % gateModes.length] }),
    ...(variantModes.length && { variant: variantModes[i % variantModes.length] }),
  }));
}
