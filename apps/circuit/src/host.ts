// host.ts — the host side of a compiled kernel: memory, knobs, and
// the crossing into WebAssembly.

import type { Shape } from './kernel.ts';
import type { Layout, Lowered } from './lower.ts';

/**
 * everything that is needed to run a kernel, and nothing of the
 * compiler: this can cross to a worker or a worklet
 */
export interface Compiled {
  shape: Shape;
  layout: Layout;
  wasm: Uint8Array;
  module?: WebAssembly.Module;
  counts: number[];
}
export const compiled = (
  k: { shape: Shape },
  low: Lowered
): Compiled => ({
  shape: k.shape, layout: low.layout, wasm: low.wasm,
  counts: low.plan.counts,
});

/**
 * whether this engine knows 128-bit SIMD: a module with one splat
 * and one bitmask, asked for but not run
 */
let simd: boolean | null = null;

export const hasSimd = (): boolean =>
  (simd ??= WebAssembly.validate(
    new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1,
      0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ])
  ));

export class Engine {
  declare k: { shape: Shape };
  declare low: { layout: Layout };
  declare mem: Float64Array | Float32Array;
  declare run: (n: number) => number;
  constructor(
    k: { shape: Shape },
    low: {
      layout: Layout;
      wasm: Uint8Array;
      module?: WebAssembly.Module;
    }
  ) {
    this.k = k;
    this.low = low;
    const x = new WebAssembly.Instance(
      low.module
        ?? new WebAssembly.Module(low.wasm as BufferSource),
      {}
    ).exports as any;
    this.mem =
      low.layout.size === 8
        ? new Float64Array(x.memory.buffer)
        : new Float32Array(x.memory.buffer);
    this.run = x.run;
    this.reset();
  }
  private copies(): number {
    return this.low.layout.pack === 'copies'
      ? this.low.layout.lanes
      : 1;
  }
  /**
   * knobs of one copy, by key; the ones not named keep their value
   */
  set(values: Record<string, number>, copy = 0): void {
    const { layout } = this.low;
    const n = this.copies();
    this.k.shape.knobs.forEach((q, i) => {
      if (q.key in values)
        this.mem[layout.knobs / layout.size + i * n + copy] =
          values[q.key];
    });
  }
  /**
   * nominal knobs, initial state, initial guesses, in every copy
   */
  reset(): void {
    const { layout } = this.low;
    const n = this.copies();
    const { knobs, state, guess } = this.k.shape;
    const fill = (at: number, xs: number[]) =>
      xs.forEach((x, i) => {
        for (let j = 0; j < n; j++)
          this.mem[at / layout.size + i * n + j] = x;
      });
    fill(
      layout.knobs,
      knobs.map((q) => q.value)
    );
    fill(layout.state, state);
    fill(layout.guess, guess);
  }
  view(at: number, n: number): Float64Array | Float32Array {
    return this.mem.subarray(
      at / this.low.layout.size,
      at / this.low.layout.size + n
    );
  }
  input(i: number): Float64Array | Float32Array {
    return this.view(this.low.layout.in[i], this.low.layout.block);
  }
  output(i: number): Float64Array | Float32Array {
    return this.view(
      this.low.layout.out[i],
      this.low.layout.block * this.copies()
    );
  }
  get state(): Float64Array | Float32Array {
    return this.view(
      this.low.layout.state,
      this.k.shape.state.length * this.copies()
    );
  }
  get guess(): Float64Array | Float32Array {
    return this.view(
      this.low.layout.guess,
      this.k.shape.guess.length * this.copies()
    );
  }
}
