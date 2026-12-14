// A replay owner belongs to one input node of a stage graph. Checkpoints are
// sealed by continuing on a clone. Only the current plan's prefix is retained.
import type { Module } from './function.ts';
import type { Applicable } from './types.ts';
import { changes, Pipeline } from './pass.ts';

export interface ReplayOptions<M, E> {
  /** Copy any mutable side data as well as the module. Defaults to Module.clone. */
  copy?: (input: M) => M;
  /** Call run once synchronously. Return immutable observations, never live IR. */
  capture?: (module: M, pass: Applicable, index: number, run: () => boolean) => E;
}
export interface ReplayPlan<C = undefined> {
  /** Select enabled steps with this context. */
  context?: C;
  /** Stop after this many enabled steps. */
  stop?: number;
  /** Retain one boundary or every boundary of this run (default: final). */
  keep?: number | 'all';
}
export interface ReplayStep<E> {
  readonly slot: string;
  readonly name: string;
  readonly changed: boolean;
  readonly evidence: E;
}
export interface ReplayResult<M, E> {
  module: M;
  steps: readonly ReplayStep<E>[];
  reused: number;
  executed: number;
}

export class Replay<M extends Module<any>, E> {
  declare private input: M;
  declare private copy: (m: M) => M;
  declare private capture: ReplayOptions<M, E>['capture'];
  declare private saved: Map<number, M>;
  declare private passes: readonly Applicable[];
  declare private records: readonly ReplayStep<E>[];

  constructor(input: M, options: ReplayOptions<M, E>) {
    this.input = input;
    this.copy = options.copy ?? (m => m.clone() as M);
    this.capture = options.capture;
    this.saved = new Map();
    this.passes = [];
    this.records = [];
  }

  clear(): void {
    this.saved.clear();
    this.passes = [];
    this.records = [];
  }

  run<C>(plan: Pipeline<C>, options: ReplayPlan<C> = {}): ReplayResult<M, E> {
    const steps = plan.active(options.context);
    const { stop = steps.length, keep = stop } = options;
    if (plan.ir && plan.ir !== this.input.ir)
      throw new TypeError(`pipeline ${plan.name} expects ${plan.ir.name}, got ${this.input.ir.name}`);
    if (!Number.isInteger(stop) || stop < 0 || stop > steps.length ||
        (keep !== 'all' && (!Number.isInteger(keep) || keep < 0 || keep > stop)))
      throw new TypeError('replay expects 0 <= keep <= stop <= pipeline length');
    const saved = new Map<number, M>();
    let reused = 0;
    for (let i = 0; i < stop; i++) {
      if (this.passes[i] !== steps[i].pass || this.records[i].slot !== steps[i].id || steps[i].pass instanceof Pipeline) break;
      const checkpoint = this.saved.get(i + 1);
      if (checkpoint && (keep === 'all' || i + 1 <= keep)) {
        if (keep === 'all' || keep === i + 1) saved.set(i + 1, checkpoint);
        reused = i + 1;
      }
    }

    let module = this.copy(this.saved.get(reused) ?? this.input);
    const records = this.records.slice(0, reused);
    for (let i = reused; i < stop; i++) {
      const { pass, id } = steps[i];
      let changed: boolean | undefined;
      const run = () => {
        if (changed !== undefined) throw new TypeError('capture must call run once');
        return changed = changes(pass, module, id);
      };
      let evidence: E;
      if (this.capture) evidence = this.capture(module, pass, i, run);
      else {
        run();
        evidence = undefined as E;
      }
      if (changed === undefined) throw new TypeError('capture must call run once');
      records.push(Object.freeze({ slot: id, name: pass.name, changed, evidence }));
      if (keep === 'all' || keep === i + 1) {
        saved.set(i + 1, module);
        module = this.copy(module);
      }
    }
    this.saved = saved;
    this.passes = steps.slice(0, stop).map(s => s.pass);
    this.records = Object.freeze(records);
    return { module, steps: this.records, reused, executed: stop - reused };
  }
}

export function replay<M extends Module<any>, E = undefined>(input: M, options: ReplayOptions<M, E> = {}): Replay<M, E> {
  return new Replay(input, options);
}
