// stages.ts — a compilation as a graph of stages: each node computes its value from its dependencies' values, once,
// and again only when one of them changed. set() replaces a node's value (an input), invalidate() recomputes it. The
// graph's type N maps each node's name to its value's type, so get('asm') is typed.

import { Documented } from './docs.ts';
import { TkError, strict, didYouMean, describe } from './diag.ts';
import { stageStep } from './instrument.ts';

/** The public handle for a declaration. Reading it never demands the stage. */
export class Stage<K extends string = string, Name extends K = K> extends Documented {
  #node: Node;
  #label?: string;
  constructor(node: Node) {
    super();
    this.#node = node;
  }
  get name(): Name {
    return this.#node.name as Name;
  }
  get dependencies(): readonly K[] {
    return this.#node.deps.slice() as K[];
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
  declare info: Stage;
  declare name: string;
  declare deps: string[];
  declare f: (...a: any[]) => unknown;
  declare value: unknown;
  version = 0;
  seen: number[] | null = null;
  fixed = false;
  runs = 0;

  constructor(name: string, deps: string[], f: (...a: any[]) => unknown) {
    this.name = name;
    this.deps = deps.slice();
    this.f = f;
    this.info = new Stage(this);
  }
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
    this._nodes.set(name, new Node(name, deps as string[], f as (...a: any[]) => unknown));
    return this;
  }
  /** Live handles in declaration order, without invoking computations or documentation callbacks. */
  stages(): readonly Stage<keyof N & string>[] {
    return [...this._nodes.values()].map(n => n.info as Stage<keyof N & string>);
  }
  stageNamed<K extends keyof N & string>(name: K): Stage<keyof N & string, K> {
    return this._get(name).info as Stage<keyof N & string, K>;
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
