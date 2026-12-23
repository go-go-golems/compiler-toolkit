// interp.ts — a kernel run by the evals of its ops, one value at a
// time. It decides nothing about loops or registers: it evaluates
// every value for every try. The compiled code has to give the same
// bits.

import { rootsOf } from './kernel.ts';
import type { Kernel } from './kernel.ts';
import { evalOp } from './ir.ts';
import type { Ctx, V } from './ir.ts';
import { MAX_TRIES } from './lower.ts';

export class Interp {
  declare k: Kernel;
  declare values: V[];
  knob: Record<string, number> = {};
  state: number[] = [];
  guess: number[] = [];
  tries = 0;
  constructor(k: Kernel) {
    this.k = k;
    this.values = (k.mod.fn(k.fn).values() as V[]).filter(
      (v) => v.hasResult
    );
    for (const q of k.shape.knobs) this.knob[q.key] = q.value;
    this.state = k.shape.state.slice();
    this.guess = k.shape.guess.slice();
  }
  eval(ctx: Ctx): Map<V, unknown> {
    const got = new Map<V, unknown>();
    for (const v of this.values)
      got.set(
        v,
        evalOp(
          v,
          v.args.map((a: V) => got.get(a)),
          ctx
        )
      );
    return got;
  }
  /** one time step; the outputs */
  step(input: Record<string, number>): number[] {
    const r = rootsOf(this.k);
    for (let t = 1; ; t++) {
      const got = this.eval({
        knob: this.knob, input, state: this.state,
        guess: this.guess, s: [0, 0],
      });
      this.guess = r.guess.map((v) => got.get(v) as number);
      if (r.done && !got.get(r.done) && t < MAX_TRIES) continue;
      this.tries += t;
      this.state = r.state.map((v) => got.get(v) as number);
      return r.out.map((v) => got.get(v) as number);
    }
  }
  /** the outputs at one point of the plane */
  at(re: number, im: number): number[] {
    const got = this.eval({
      knob: this.knob, input: {}, state: [], guess: [], s: [re, im],
    });
    return rootsOf(this.k).out.map((v) => got.get(v) as number);
  }
}
