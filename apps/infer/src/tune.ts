// tune.ts — build every candidate, time it on this machine, keep the fastest. The clock and the engine are the
// caller's: the same function runs in a browser worker and in Node.
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { lower, tactics } from './tactics.ts';
import type { Problem, Tactic } from './tactics.ts';

export interface Built { tactic: Tactic; bytes: Uint8Array; run(a: Float32Array, b: Float32Array): Float32Array; call(): void }
export interface Timing { tactic: string; ms: number; samples: number[]; bytes: number }

export function build(t: Tactic, p: Problem): Built {
  const program = lower(t, p);
  mid.standard.run(program.ir);
  const bytes = wasmBinary(program);
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes as BufferSource));
  const heap = new Float32Array((exports.memory as WebAssembly.Memory).buffer);
  const at = [16, 16 + 4 * p.M * p.K, 16 + 4 * (p.M * p.K + p.K * p.N)] as const;
  const f = exports.matmul as (a: number, b: number, y: number) => void;
  const call = () => f(...at);
  return { tactic: t, bytes, call, run(a, b) {
    heap.set(a, at[0] / 4); heap.set(b, at[1] / 4);
    call();
    return heap.slice(at[2] / 4, at[2] / 4 + p.M * p.N);
  } };
}

/** Each sample repeats the kernel until it lasts about `target` ms, then divides. The score is the median. */
export function time(k: Built, { samples = 5, target = 2, now = () => performance.now() } = {}): number[] {
  let n = 1;
  for (;;) {
    const t = now();
    for (let i = 0; i < n; i++) k.call();
    if (now() - t >= target || n > 1e7) break;
    n *= 2;
  }
  return Array.from({ length: samples }, () => {
    const t = now();
    for (let i = 0; i < n; i++) k.call();
    return (now() - t) / n;
  });
}
export const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

export function tune(p: Problem, options?: Parameters<typeof time>[1]): Timing[] {
  const a = Float32Array.from({ length: p.M * p.K }, (_, i) => Math.fround(Math.sin(i + 1)));
  const b = Float32Array.from({ length: p.K * p.N }, (_, i) => Math.fround(Math.cos(i + 1)));
  return tactics.filter(t => t.supports(p)).map(t => {
    const k = build(t, p);
    k.run(a, b);
    const samples = time(k, options);
    return { tactic: t.name, ms: median(samples), samples, bytes: k.bytes.length };
  }).sort((x, y) => x.ms - y.ms);
}
