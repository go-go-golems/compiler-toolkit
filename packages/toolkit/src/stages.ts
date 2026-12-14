// stages.ts — a compilation as a graph of stages: each node computes its value from its dependencies' values, once,
// and again only when one of them changed. set() replaces a node's value (an input), invalidate() recomputes it. The
// graph's type N maps each node's name to its value's type, so get('asm') is typed.

import { Documented } from './docs.ts';
import { TkError, strict, didYouMean, describe } from './diag.ts';
import { stageStep } from './instrument.ts';

/** A detached description, independent of demand and the stored values. */
export interface StageInfo<K extends string = string> {
  readonly name: K;
  readonly dependencies: readonly K[];
  readonly assigned: boolean;
}

/** An existing stage the compiler offers to its clients. */
export interface StageOutput<K extends string = string> {
  readonly stage: K;
  readonly label: string;
}

interface Node {
  label?: string;
  info: Documented;
  name: string;
  deps: string[];
  f: (...a: any[]) => unknown;
  value: unknown;
  version: number;
  seen: number[] | null;
  fixed: boolean;
  runs: number;
}

type DepValues<N, D extends readonly unknown[]> = { -readonly [I in keyof D]: D[I] extends keyof N ? N[D[I]] : never };

export class StageGraph<N extends Record<string, unknown> = {}> extends Documented {
  declare name: string;
  declare _nodes: Map<string, Node>;
  constructor(name: string) {
    super();
    this.name = name;
    this._nodes = new Map();
    return strict(this, t => `stage graph ${t.name}`);
  }
  /** node(name, f) or node(name, [deps], (…depValues) => value) */
  node<const K extends string, R>(name: K, f: () => R): StageGraph<N & { [P in K]: R }>;
  node<const K extends string, const D extends readonly (keyof N & string)[], R>(
    name: K,
    deps: D,
    f: (...values: DepValues<N, D>) => R,
  ): StageGraph<N & { [P in K]: R }>;
  node(name: string, deps: unknown, f?: unknown): unknown {
    if (typeof deps === 'function') [f, deps] = [deps, []];
    if (typeof f !== 'function') throw new TypeError(`node('${name}', …) needs a function, got ${describe(f)}`);
    for (const d of deps as string[]) this._get(d, name);
    this._nodes.set(name, {
      name,
      info: new Documented(),
      deps: (deps as string[]).slice(),
      f: f as (...a: any[]) => unknown,
      value: undefined,
      version: 0,
      seen: null,
      fixed: false,
      runs: 0,
    });
    return this;
  }
  /** Mark a stage as an output without computing it. */
  output(name: keyof N & string, label: string): this {
    this._get(name).label = label;
    return this;
  }
  /** Public endpoints in node declaration order. */
  get outputs(): readonly StageOutput<keyof N & string>[] {
    const out: StageOutput<keyof N & string>[] = [];
    for (const n of this._nodes.values())
      if (n.label !== undefined) out.push({ stage: n.name as keyof N & string, label: n.label });
    return out;
  }
  /** Read the topology without invoking stage computations or documentation callbacks. */
  describeStages(): readonly StageInfo<keyof N & string>[] {
    return [...this._nodes.values()].map(n => ({
      name: n.name as keyof N & string,
      dependencies: n.deps.slice() as (keyof N & string)[],
      assigned: n.fixed,
    }));
  }
  stageNamed(name: keyof N & string): Documented {
    return this._get(name).info;
  }
  get<K extends keyof N & string>(name: K): N[K] {
    const n = this._get(name);
    this._ensure(n, []);
    return n.value as N[K];
  }
  /** use this value for a node; the nodes after it recompute when read */
  set<K extends keyof N & string>(name: K, value: N[K]): this {
    const n = this._get(name);
    n.value = value;
    n.version++;
    n.fixed = true;
    return this;
  }
  /** forget a node's value (and any set()): it recomputes when read */
  invalidate(name: keyof N & string): this {
    const n = this._get(name);
    n.value = undefined;
    n.seen = null;
    n.fixed = false;
    return this;
  }
  /** how many times a node has been computed */
  runs(name: keyof N & string): number {
    return this._get(name).runs;
  }
  get names(): string[] {
    return [...this._nodes.keys()];
  }
  _get(name: string, from?: string): Node {
    const n = this._nodes.get(name);
    if (!n)
      throw new TypeError(
        `stage graph ${this.name} has no node '${name}'${didYouMean(name, [...this._nodes.keys()])}${from ? ` (a dependency of ${from})` : ''}`,
      );
    return n;
  }
  _ensure(n: Node, path: string[]): void {
    if (path.includes(n.name)) throw new TkError(`stage graph ${this.name}: a cycle ${[...path, n.name].join(' -> ')}`);
    for (const d of n.deps) this._ensure(this._nodes.get(d)!, [...path, n.name]);
    if (n.fixed) return;
    const now = n.deps.map(d => this._nodes.get(d)!.version);
    if (n.seen && now.every((v, i) => v === n.seen![i])) return;
    // a step instruments see (time per stage), but not an actor: what a node builds is 'build', what it runs is its passes'
    n.value = stageStep(n.name, () => n.f(...n.deps.map(d => this._nodes.get(d)!.value)), null, false);
    n.version++;
    n.runs++;
    n.seen = now;
  }
}
