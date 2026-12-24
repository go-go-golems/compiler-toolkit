// stages.ts — a compilation as a graph of stages: each node computes its value from its dependencies' values, once,
// and again only when one of them changed. set() replaces a node's value (an input), invalidate() recomputes it. The
// graph's type N maps each node's name to its value's type, so get('asm') is typed.

import { Collection } from './collection.ts';
import { Documented } from './docs.ts';
import { TkError, strict, didYouMean, describe } from './diag.ts';
import { stageStep } from './instrument.ts';

type Schema = Record<string, unknown>;
type Key<N> = keyof N & string;

// A dynamically selected handle can only accept a value valid for every possible key.
type Writable<N, K extends keyof N> = (K extends keyof N ? (value: N[K]) => void : never) extends
  (value: infer V) => void ? V : never;

/** Preserve the association of each literal stage name with its value type. */
export class Stages<N extends Schema> extends Collection<Key<N>, Stage<N>> {
  constructor(label: string, order: readonly Stage<N>[]) {
    super(label, order, s => s.name);
  }
  get<K extends Key<N>>(name: K): Stage<N, K> {
    return super.get(name) as Stage<N, K>;
  }
  filter(test: (s: Stage<N>) => unknown): Stages<N> {
    return new Stages(this.missing, [...this].filter(test));
  }
}

/** The public handle for a declaration. Reading it never demands the stage. */
export class Stage<N extends Schema, Name extends Key<N> = Key<N>> extends Documented {
  #node: Node;
  #graph: StageGraph<N>;
  #label?: string;
  constructor(graph: StageGraph<N>, node: Node) {
    super();
    this.#graph = graph;
    this.#node = node;
  }
  get name(): Name {
    return this.#node.name as Name;
  }
  dependencies(): Stages<N> {
    const stages = this.#graph.stages();
    return new Stages('no dependency', this.#node.deps.map(d => stages.get(d as Key<N>)));
  }
  get(): N[Name] { return this.#graph.get(this.name); }
  set(value: N[Name] & Writable<N, Name>): this { this.#graph.set(this.name, value); return this; }
  invalidate(): this { this.#graph.invalidate(this.name); return this; }
  describe() {
    return { name: this.name, dependencies: this.#node.deps.slice() as Key<N>[],
      assigned: this.assigned, runs: this.runs, label: this.label };
  }
  get assigned(): boolean {
    return this.#node.fixed;
  }
  get runs(): number {
    return this.#node.runs;
  }
  /** Mark this stage as an independently selectable compiler output. */
  output(label: string): this {
    this.#label = label;
    return this;
  }
  get label(): string | undefined {
    return this.#label;
  }
}

class Node {
  declare info: Stage<any>;
  declare name: string;
  declare deps: string[];
  declare f: (...a: any[]) => unknown;
  declare same: ((old: any, now: any) => boolean) | undefined;
  declare value: unknown;
  version = 0;
  seen: number[] | null = null;
  fixed = false;
  runs = 0;

  constructor(graph: StageGraph<any>, name: string, deps: string[], f: (...a: any[]) => unknown, same?: (old: any, now: any) => boolean) {
    this.name = name;
    this.deps = deps.slice();
    this.f = f;
    this.same = same;
    this.info = new Stage(graph, this);
  }
}

/** `same(old, now)`: true when a stage's new value is as good as the one it had; the stages after it then keep theirs */
export type NodeOptions<R> = { same?: (old: R, now: R) => boolean };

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
  /** node(name, f) or node(name, [deps], (…depValues) => value), and as a last argument { same } */
  node<const K extends string, R>(name: K, f: () => R, options?: NodeOptions<R>): StageGraph<N & { [P in K]: R }>;
  node<const K extends string, const D extends readonly (keyof N & string)[], R>(
    name: K,
    deps: D,
    f: (...values: DepValues<N, D>) => R,
    options?: NodeOptions<R>,
  ): StageGraph<N & { [P in K]: R }>;
  node(name: string, deps: unknown, f?: unknown, options?: unknown): unknown {
    if (typeof deps === 'function') [options, f, deps] = [f, deps, []];
    if (typeof f !== 'function') throw new TypeError(`node('${name}', …) needs a function, got ${describe(f)}`);
    const same = (options as NodeOptions<unknown> | undefined)?.same;
    if (same !== undefined && typeof same !== 'function') throw new TypeError(`node('${name}', …): same needs a function, got ${describe(same)}`);
    for (const d of deps as string[]) this._get(d, name);
    const inputs = deps as string[];
    const compute = f as (...a: any[]) => unknown;
    const existing = this._nodes.get(name);
    if (existing) {
      // Consumers remember the producer's version. Keep that clock and the
      // public handle alive when replacing the computation behind a name.
      existing.deps = inputs.slice();
      existing.f = compute;
      existing.same = same;
      this.invalidate(name);
    } else this._nodes.set(name, new Node(this, name, inputs, compute, same));
    return this;
  }
  /** Live handles in declaration order, without invoking computations or documentation callbacks. */
  stages(): Stages<N> {
    return new Stages(`stage graph ${this.name} has no node`, [...this._nodes.values()].map(n => n.info as Stage<N>));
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
    const value = stageStep(n.name, () => n.f(...n.deps.map(d => this._nodes.get(d)!.value)), null, false);
    n.runs++;
    // the value it had is as good: the stages after this one have nothing to do
    if (n.seen && n.same && n.same(n.value, value)) {
      n.seen = now;
      return;
    }
    n.value = value;
    n.version++;
    n.seen = now;
  }
}
