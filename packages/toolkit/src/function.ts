// Blocks, functions, modules and the lifetime of cached analyses.
import type { IR, Op } from './ir.ts';
import { Value, newValue, countEdges, addUsesFrom, applyPass } from './value.ts';
import { ALL_ATTRS } from './attributes.ts';
import { makeBuilder } from './cursor.ts';
import type { Place } from './cursor.ts';
import type { AnalysisLike, Applicable, BuilderOf, Edge, OpNames, ResultOf, Shape, Val, ValOf } from './types.ts';
import { TkError, strict, checks, didYouMean, describe, print } from './diag.ts';
import { currentBy, withBy } from './context.ts';

/** a deep copy of plain data (arrays, plain objects, primitives): structuredClone is missing in QuickJS */
const copyData = (x: any): any =>
  Array.isArray(x)
    ? x.map(copyData)
    : x !== null && typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, copyData(v)]))
      : x;

/** an entry of a module's log */
export interface LogEvent {
  fn: string;
  by: string;
  what: string;
  value?: Value<any>;
}

// ------------------------------------------------------------------ blocks, functions, modules
export class Block<S extends Shape = any> {
  declare fn: Fn<S>;
  declare _name: string;
  declare _values: Val<S>[];
  /** the blocks whose terminators go to this one, each with the number of its edges that do (T1: kept as edges are
   * made and unmade, in the order they were made) */
  declare _predEdges: Map<Block<S>, number>;
  /** where in _values the last position search ended (T5: _indexOf looks there first) */
  declare _hint: number;
  /** the value whose region this block is; null for a block of the function */
  declare owner: Value<S> | null;
  constructor(fn: Fn<S>, name: string, owner: Value<S> | null = null) {
    this.fn = fn;
    this._name = name;
    this.owner = owner;
    if (!owner) fn._nameBlock(name, 1); // regions have no names of their own
    this._values = [];
    this._predEdges = new Map();
    this._hint = 0;
    return strict(this, t => `block ${t.name}`);
  }
  /** its name, unique in its function as addBlock gives it (a rename keeps the function's set of names) */
  get name(): string {
    return this._name;
  }
  set name(n: string) {
    if (!this.owner) this.fn._nameBlock(this._name, -1);
    this._name = n;
    if (!this.owner) this.fn._nameBlock(n, 1);
  }
  values(): Val<S>[] {
    return [...this._values];
  }
  /** its values, and after each one everything in its regions */
  deep(): Val<S>[] {
    const out: Val<S>[] = [];
    const walk = (b: Block<S>) => {
      for (const v of b._values) {
        out.push(v);
        if (v.regions) for (const r of v.regions) walk(r as Block<S>);
      }
    };
    walk(this);
    return out;
  }
  /** what a region yields: the arguments of its last value */
  get yields(): Val<S>[] {
    const t = this.terminator;
    if (!t || t.kind !== 'yield') throw new TkError(`block ${this.name} does not end with yield`);
    return [...t.args] as Val<S>[];
  }
  /** is this block `other`, or in a region (of a region …) of one of its values? */
  within(other: Block<S>): boolean {
    for (let b: Block<S> | null = this; b; b = b.owner ? b.owner.block : null) if (b === other) return true;
    return false;
  }
  /** remove this block and everything in it (see fn.removeBlocks) */
  remove(): void {
    this.fn.removeBlocks([this]);
  }
  get terminator(): Val<S> | null {
    const l = this._values[this._values.length - 1];
    return l && l.op.terminator ? l : null;
  }
  get succs(): Block<S>[] {
    return this.terminator?.targets ?? [];
  }
  /** the blocks whose terminators go to this one, each once, in the order their edges were made (a copy) */
  get preds(): Block<S>[] {
    return [...this._predEdges.keys()];
  }
  /** the leading values of one kind (_insert keeps a block's parameters, and its phis, first) */
  _leadingCount(kind: string): number {
    const vs = this._values;
    let n = 0;
    while (n < vs.length && vs[n].kind === kind) n++;
    return n;
  }
  _leading(kind: string): Val<S>[] {
    const vs = this._values;
    let n = 0;
    while (n < vs.length && vs[n].kind === kind) n++;
    return vs.slice(0, n);
  }
  get phis(): Val<S>[] {
    return this._leading('phi');
  }
  /** the block's parameters (tk.frag.edges): values its incoming edges pass */
  get params(): Val<S>[] {
    return this._leading('arg');
  }
  /** an edge to this block, passing these values to its parameters (tk.frag.edges terminators take edges) */
  to(...args: Value<S>[]): Edge<S> {
    return { block: this, args: args as Val<S>[] };
  }
  /**
   * v's position in the block, -1 if it is not there (T5). The search starts where the last one ended and goes outward:
   * a pass that walks a block and inserts or erases as it goes finds each place after a few steps, where an indexOf
   * from the start made the walk quadratic in the block's size.
   */
  _indexOf(v: Value<S>): number {
    const vs = this._values as Value<S>[];
    const n = vs.length;
    const h = this._hint < n ? this._hint : n - 1;
    for (let d = 0; h + d < n || h - d >= 0; d++) {
      if (h + d < n && vs[h + d] === v) return (this._hint = h + d);
      if (h - d >= 0 && vs[h - d] === v) return (this._hint = h - d);
    }
    return -1;
  }
  _insert(v: Value<S>, before?: Value<S> | null): void {
    const x = v as Val<S>;
    if (before) {
      const k = this._indexOf(before);
      if (k < 0) throw new TkError(`${before.ref} is not in block ${this.name}`);
      this._values.splice(k, 0, x);
    } else if (v.kind === 'arg') {
      this._values.splice(this._leadingCount('arg'), 0, x);
    } else if (v.kind === 'phi') {
      this._values.splice(this._leadingCount('phi'), 0, x);
    } else {
      const t = this.terminator;
      if (t) throw new TkError(`block ${this.name} already ends with ${t.kind}: b.at(another block) first`);
      this._values.push(x);
    }
    v.block = this;
  }
  toString(): string {
    return this.name;
  }
}

/** a graph view: the nodes, an entry, and each node's successors (the standard library's graph algorithms take one) */
export interface GraphView<N> {
  nodes: N[];
  entry?: N;
  succ(n: N): N[];
}

export class Fn<S extends Shape = any> {
  declare module: Module<S> | null;
  declare name: string;
  declare ir: IR<S>;
  /** an expression graph (an IR without blocks), not a function */
  declare expr: boolean;
  declare blocks: Block<S>[];
  declare params: Val<S>[];
  declare entry: Block<S>;
  /** an expression graph's root */
  declare root: Value<S> | null;
  declare revision: number;
  declare cfgRevision: number;
  declare _exprValues: Val<S>[];
  /** the id the next value with a result takes */
  declare nextId: number;
  /** whatever a frontend keeps about the function (return count, flags, …) */
  declare meta: Record<string, any>;
  declare _cache: Map<unknown, { rev: number; result: unknown }>;
  /** how many blocks have each name (addBlock's uniqueness check, T6) */
  declare _blockNames: Map<string, number>;
  constructor(module: Module<S> | null, name: string, ir: IR<S>, expr: boolean) {
    this.module = module;
    this.name = name;
    this.ir = ir;
    this.expr = expr;
    this.blocks = [];
    this.params = [];
    this.entry = null as unknown as Block<S>; // set as soon as the function gets its first block
    this.root = null;
    this.revision = 0;
    this.cfgRevision = 0;
    this._exprValues = [];
    this.nextId = 0;
    this.meta = {};
    this._cache = new Map();
    this._blockNames = new Map();
    return strict(this, t => (t.expr ? 'expression graph' : `function ${t.name}`));
  }
  static _expression<S extends Shape>(ir: IR<S>): Fn<S> {
    return new Fn<S>(null, '(expression)', ir, true);
  }
  _writable(): void {
    this.module?._writable();
  }
  _nameBlock(name: string, d: number): void {
    const n = (this._blockNames.get(name) ?? 0) + d;
    if (n > 0) this._blockNames.set(name, n);
    else this._blockNames.delete(name);
  }

  _log(by: string, what: string, value?: Value<any>): void {
    this.revision++;
    // the control flow: blocks added or removed, a terminator made, erased, moved or replaced, an edge given another
    // target; not a terminator's operands or attributes
    if (what === 'block' || what === 'set-edge' || (value && value.op.terminator && (what === 'create' || what === 'erase' || what === 'move' || what === 'replace'))) this.cfgRevision++;
    if (this.module) {
      this.module.revision++;
      this.module.log.push({ fn: this.name, by, what, value });
    }
  }
  _create(op: Op, args: Value<any>[], attrs: object, place: Place): Val<S> {
    this._writable();
    const by = place.by ?? currentBy();
    const v = newValue(op, {
      id: op.hasResult(attrs) ? (place.id ?? this.nextId++) : null,
      args: [...args],
      attrs: { ...attrs },
      fn: this,
      targets: place.targets ?? null,
      edgeArgc: place.edgeArgc ?? null,
      incomingBlocks: op.name === 'phi' ? [] : null,
      loc: place.loc ?? null,
      _origin: [...(place.origin ?? [])],
      _history: [{ by, what: 'created' }],
    });
    addUsesFrom(v, 0);
    if (place.block) {
      place.block._insert(v, place.before);
      if (v.targets) countEdges(v, 1);
    }
    else if (this.expr) this._exprValues.push(v as Val<S>);
    else if (op.name !== 'param') throw new TkError(`no current block to put ${op.name} in: b.at(block) first`);
    this._log(by, 'create', v);
    return v as Val<S>;
  }
  /** erase values together: every use of each must be another of them (a dead set, whatever its order) */
  eraseAll(values: Iterable<Value<S>>): number {
    this._writable();
    const set = new Set<Value<any>>(values);
    for (const v of [...set]) for (const r of v.regions ?? []) for (const x of r.deep()) set.add(x);
    for (const v of set) {
      if (v.fn !== this) throw new TkError(`eraseAll: ${v.ref} belongs to ${v.fn.name}, not ${this.name}`);
      const outside = v.uses.find(u => !set.has(u));
      if (outside)
        throw new TkError(
          `eraseAll: ${v.ref} (${v.kind}) is used by ${outside.ref} (${outside.kind}), which is not erased with it`,
        );
    }
    const by = currentBy();
    for (const v of set) if (!v._erased) v._detach(by, 'erased');
    for (const v of set) this._log(by, 'erase', v);
    return set.size;
  }
  /** a builder on this function: at the end of a block (default: the entry), or just before a value */
  builder(at: Block<S> | Value<S> = this.entry): BuilderOf<S> {
    this._writable();
    if (at instanceof Value) {
      if (at.fn !== this || !at.block) throw new TkError(`builder: ${at.ref} is not a value in ${this.name}'s blocks`);
      return makeBuilder(this.ir, this, at.block, { before: at, by: currentBy() });
    }
    if (!(at instanceof Block) || at.fn !== this)
      throw new TypeError(`builder(…) takes a block or a value of ${this.name}, got ${describe(at)}`);
    return makeBuilder(this.ir, this, at, { by: currentBy() });
  }
  /**
   * remove blocks with everything in them. No block that stays may branch to one of them, and a value in them may be
   * used only by values in them (the entry cannot go).
   */
  removeBlocks(blocks: Iterable<Block<S>>): number {
    this._writable();
    const set = new Set(blocks);
    if (!set.size) return 0;
    for (const b of set) {
      if (b.fn !== this) throw new TkError(`removeBlocks: block ${b.name} is in ${b.fn.name}, not ${this.name}`);
      if (b === this.entry) throw new TkError(`removeBlocks: ${b.name} is the entry of ${this.name}`);
    }
    for (const b of this.blocks) {
      if (set.has(b)) continue;
      const to = b.succs.find(s => set.has(s));
      if (to) throw new TkError(`removeBlocks: ${b.name} still branches to ${to.name}`);
    }
    this.eraseAll([...set].flatMap(b => b.deep()));
    this.blocks = this.blocks.filter(b => !set.has(b));
    for (const b of set) this._nameBlock(b.name, -1);
    this._log(currentBy(), 'block');
    return set.size;
  }
  /** put the function's blocks in this order: the same blocks, each once, the entry first */
  orderBlocks(blocks: Block<S>[]): this {
    this._writable();
    const mine = new Set(this.blocks);
    const given = new Set(blocks);
    if (blocks.length !== this.blocks.length || given.size !== blocks.length || blocks.some(b => !mine.has(b)))
      throw new TkError(`orderBlocks: not an order of the blocks of ${this.name}`);
    if (blocks[0] !== this.entry) throw new TkError(`orderBlocks: the entry ${this.entry.name} must stay first`);
    this.blocks.splice(0, this.blocks.length, ...blocks);
    this._log(currentBy(), 'order');
    return this;
  }
  /**
   * a new block (it does not move the builder), last, or at { before: block } or { after: block }; a block put before
   * the entry becomes the entry
   */
  addBlock(name?: string | null, at: { before?: Block<S>; after?: Block<S> } = {}): Block<S> {
    this._writable();
    let n = name ?? `b${this.blocks.length}`;
    while (this._blockNames.has(n)) n += "'";
    const b = new Block<S>(this, n);
    const ref = at.before ?? at.after;
    if (ref === undefined) this.blocks.push(b);
    else {
      const k = this.blocks.indexOf(ref);
      if (k < 0) throw new TkError(`addBlock: ${describe(ref)} is not a block of ${this.name}`);
      this.blocks.splice(at.before ? k : k + 1, 0, b);
      if (at.before === this.entry) this.entry = b;
    }
    this._log(currentBy(), 'block');
    return b;
  }
  block(name: string): Block<S> {
    const b = this.blocks.find(x => x.name === name);
    if (!b)
      throw new TypeError(
        `function ${this.name} has no block '${name}'${didYouMean(
          name,
          this.blocks.map(x => x.name),
        )}`,
      );
    return b;
  }
  /** the values in block order, each followed by those in its regions (an expression graph: in creation order), optionally of one op */
  values(): Val<S>[];
  values<K extends OpNames<S>>(kind: K): ValOf<S, K>[];
  values(kind?: string): Val<S>[] {
    if (kind !== undefined) this.ir.ops().get(kind);
    const all = this.expr ? [...this._exprValues] : this.blocks.flatMap(b => b.deep());
    return kind === undefined ? all : all.filter(v => v.kind === kind);
  }
  get size(): number {
    return this.values().length;
  }
  /** the block graph, as a view the standard library's graph algorithms take */
  get graph(): GraphView<Block<S>> & { entry: Block<S> } {
    return { nodes: this.blocks, entry: this.entry, succ: b => b.succs };
  }
  /** an analysis' result for this revision (computed once, then cached) */
  get<A extends AnalysisLike>(analysis: A): ResultOf<A> {
    const a = analysis as any;
    const compute = typeof a === 'function' ? a : a?.compute;
    if (typeof compute !== 'function')
      throw new TypeError(
        `get(…) needs an analysis (tk.analysis(…) or a function of a function), got ${describe(analysis)}`,
      );
    const name = a.analysisName ?? a.name ?? 'analysis';
    const rev = () => (a.on === 'cfg' ? this.cfgRevision : this.revision);
    const c = this._cache.get(analysis);
    if (c && c.rev === rev()) return c.result as ResultOf<A>;
    const at = rev();
    const result = guard(compute(this), () => {
      if (rev() !== at)
        throw new TkError(
          `${name} of ${this.name} is from revision ${at}, and ${this.name} is now at revision ${rev()}: ` +
            `call ${this.name}.get(${name}) again`,
        );
    });
    this._cache.set(analysis, { rev: at, result });
    return result as ResultOf<A>;
  }
  apply(pass: Applicable): this {
    applyPass(pass, this);
    return this;
  }
  _cloneInto(module: Module<S>): Fn<S> {
    const g = new Fn<S>(module, this.name, this.ir, false);
    const map = new Map<Value<any>, Value<any>>();
    const bmap = new Map<Block<S>, Block<S>>();
    for (const b of this.blocks) {
      const nb = new Block<S>(g, b.name);
      g.blocks.push(nb);
      bmap.set(b, nb);
      for (const a of ALL_ATTRS) if (a.has(b)) a.set(nb, a.get(b));
    }
    g.entry = bmap.get(this.entry)!;
    const copy = (v: Value<any>): Val<S> => {
      const c = newValue(v.op, {
        id: v.id,
        attrs: { ...v.attrs },
        fn: g,
        name: v.name,
        loc: v.loc,
        _origin: [v],
        _history: [],
        _cloneOf: v,
        _type: v._type,
      });
      for (const a of ALL_ATTRS) if (a.has(v)) a.set(c, a.get(v));
      map.set(v, c);
      return c as Val<S>;
    };
    g.params = this.params.map(copy);
    const fill = (b: Block<S>, into: Block<S>): void => {
      for (const v of b._values) {
        const c = copy(v);
        c.block = into;
        into._values.push(c);
        if (v.regions)
          c.regions = v.regions.map(r => {
            const nr = new Block<S>(g, r.name, c);
            fill(r as Block<S>, nr);
            return nr;
          }) as any;
      }
    };
    for (const b of this.blocks) fill(b, bmap.get(b)!);
    for (const [v, c] of map) {
      c.args = v.args.map(a => map.get(a)!);
      addUsesFrom(c, 0);
      c.targets = v.targets ? v.targets.map(t => bmap.get(t)!) : null;
      if (c.targets) countEdges(c, 1);
      c.incomingBlocks = v.incomingBlocks ? v.incomingBlocks.map(t => bmap.get(t)!) : null;
      c.edgeArgc = v.edgeArgc ? [...v.edgeArgc] : null;
    }
    g.nextId = this.nextId;
    g.meta = copyData(this.meta);
    return g;
  }
  toString(): string {
    const lines = [`fn ${this.name}(${this.params.map(p => p.ref).join(', ')}) {`];
    for (const b of this.blocks) {
      lines.push(`  ${b.name}:`);
      for (const v of b._values) lines.push(`    ${String(v).replace(/\n/g, '\n    ')}`);
    }
    lines.push('}');
    return lines.join('\n');
  }
  print(): this {
    print(String(this));
    return this;
  }
}

/** what module.diff gives */
export interface Diff {
  events: LogEvent[];
  toString(): string;
  print(): Diff;
}

export class Module<S extends Shape = any> {
  declare ir: IR<S>;
  declare revision: number;
  declare log: LogEvent[];
  declare readOnly: boolean;
  declare label: string;
  /** what tk.choose picked, with each alternative's cost (and the function, when it chose per function) */
  declare choices: { fn?: string; picked: string; costs: { name: string; cost: number }[] }[];
  declare _fns: Map<string, Fn<S>>;
  declare _snapFrom: Module<S> | null;
  declare _snapLog: number;
  /** whatever a frontend keeps about the module (globals, …) */
  declare meta: Record<string, any>;
  constructor(ir: IR<S>) {
    this.ir = ir;
    this.revision = 0;
    this.log = [];
    this.readOnly = false;
    this.label = 'module';
    this.choices = [];
    this._fns = new Map();
    this._snapFrom = null;
    this._snapLog = 0;
    this.meta = {};
    return strict(this, t => `${t.ir.name} module`);
  }
  /**
   * fn(name) finds a function; fn(name, params, (b, ...params) => { … }, opts?) defines one. opts.entry names the entry
   * block; opts.ids gives the parameters' ids (as an importer needs), opts.types their types. A parameter named null has no name.
   */
  fn(name: string): Fn<S>;
  fn<const P extends readonly (string | null)[]>(
    name: string,
    params: P,
    body?: (b: BuilderOf<S>, ...params: { -readonly [I in keyof P]: Val<S> }) => unknown,
    opts?: { entry?: string; ids?: number[]; types?: unknown[] },
  ): Fn<S>;
  fn(
    name: string,
    params?: readonly (string | null)[],
    body?: (b: BuilderOf<S>, ...params: any[]) => unknown,
    opts: { entry?: string; ids?: number[]; types?: unknown[] } = {},
  ): Fn<S> {
    if (params === undefined) {
      const f = this._fns.get(name);
      if (!f) throw new TypeError(`module has no function '${name}'${didYouMean(name, [...this._fns.keys()])}`);
      return f;
    }
    if (!this.ir.hasBlocks) throw new TypeError(`${this.ir.name} has no blocks: .use(tk.frag.cfg) to define functions`);
    if (this._fns.has(name)) throw new TypeError(`module already has a function '${name}'`);
    const f = new Fn<S>(this, name, this.ir, false);
    // built by the pass, lowering or stage running (a front end's lowering under tk.stage), else by 'build'
    const by = currentBy() === 'user' ? 'build' : currentBy();
    withBy(by, () => {
      f.entry = f.addBlock(opts.entry ?? 'entry');
      f.params = params.map((p, i) => {
        const v = f._create(this.ir.ops().get('param'), [], { index: i }, { id: opts.ids?.[i] });
        if (opts.types) v.typed(opts.types[i]);
        return p === null ? v : v.named(p);
      });
      if (body) body(makeBuilder(this.ir, f, f.entry, { by }), ...f.params);
    });
    this._fns.set(name, f);
    return f;
  }
  get fns(): Fn<S>[] {
    return [...this._fns.values()];
  }
  _writable(): void {
    if (this.readOnly) throw new TkError(`snapshot ${this.label} is read-only: .clone() gives an editable copy`);
  }
  /** remove a function from the module */
  remove(name: string): this {
    this._writable();
    this.fn(name);
    this._fns.delete(name);
    this.revision++;
    this.log.push({ fn: name, by: currentBy(), what: 'remove' });
    return this;
  }
  get size(): number {
    return this.fns.reduce((n, f) => n + f.size, 0);
  }
  apply(pass: Applicable): this {
    applyPass(pass, this);
    return this;
  }
  /** run a function with the ops' eval lambdas (control flow through the terminators' control lambdas) */
  run(name: string, args: unknown[] = [], ctx: { fuel?: number; [k: string]: any } = {}): any {
    const f = this.fn(name);
    const env = new Map<Value<any>, unknown>(f.params.map((p, i) => [p, args[i]]));
    const val = (x: Value<any>, at: Value<any>): unknown => {
      if (!env.has(x)) throw new TkError(`${at.ref} (${at.kind}) reads ${x.ref} before it is computed`);
      return env.get(x);
    };
    // a body of a region: runs its block once with these parameters and gives what it yields
    const bodyOf = (r: Block<S>) => (...given: unknown[]): unknown[] => {
      r.params.forEach((p, i) => env.set(p, given[i]));
      for (const v of r._values) {
        if (v.kind === 'arg') continue;
        if (--fuel < 0) throw new TkError(`run ${name}: out of fuel (ctx.fuel) in a region of ${r.owner!.ref}`);
        const a = v.args.map(x => val(x, v));
        if (v.kind === 'yield') return a;
        env.set(v, evalOf(v, a));
      }
      throw new TkError(`run ${name}: a region of ${r.owner!.ref} (${r.owner!.kind}) does not yield`);
    };
    const evalOf = (v: Val<S>, a: unknown[]): unknown => {
      if (!v.op.spec.eval) throw new TkError(`${this.ir.name} op '${v.kind}' has no eval: give it one to run it`);
      return v.op.spec.eval(a, v.attrs as any, ctx, v as any, v.regions ? v.regions.map(r => bodyOf(r as Block<S>)) : []);
    };
    let blk = f.entry;
    let prev: Block<S> | null = null;
    let passed: unknown[] = [];
    let fuel = ctx.fuel ?? 10_000_000;
    for (;;) {
      blk.params.forEach((p, i) => env.set(p, passed[i]));
      const phis = blk.phis;
      const incoming = phis.map(p => {
        const k = p.incomingBlocks!.indexOf(prev!);
        if (k < 0)
          throw new TkError(`phi ${p.ref} in ${blk.name} has no value for the edge from ${prev ? prev.name : 'the start'}`);
        return val(p.args[k], p);
      });
      phis.forEach((p, i) => env.set(p, incoming[i]));
      let next: Block<S> | null = null;
      for (const v of blk._values) {
        if (v.kind === 'phi' || v.kind === 'arg') continue;
        if (--fuel < 0) throw new TkError(`run ${name}: out of fuel (ctx.fuel) in block ${blk.name}`);
        const a = v.args.map(x => val(x, v));
        if (v.op.terminator) {
          const argc = v.edgeArgc;
          const nEdge = argc ? argc.reduce((x, y) => x + y, 0) : 0;
          const c = v.op.spec.control!(a.slice(0, a.length - nEdge), v.targets ?? [], ctx, v as any);
          if (c && typeof c === 'object' && 'ret' in c) return c.ret;
          if (typeof c === 'number') {
            // an edge index (tk.frag.edges): its values go to the target's parameters
            let at = a.length - nEdge;
            for (let k = 0; k < c; k++) at += argc![k];
            passed = a.slice(at, at + argc![c]);
            next = v.targets![c];
          } else {
            passed = [];
            next = (c ?? null) as Block<S> | null;
          }
          break;
        }
        env.set(v, evalOf(v, a));
      }
      if (!next) throw new TkError(`block ${blk.name} of ${name} has no terminator`);
      prev = blk;
      blk = next;
    }
  }
  /** an editable copy; every value's origin is the value it copies */
  clone(): Module<S> {
    const m = new Module<S>(this.ir);
    for (const f of this.fns) m._fns.set(f.name, f._cloneInto(m));
    m.meta = copyData(this.meta);
    return m;
  }
  /** a read-only copy that diff() compares against */
  snapshot(): Module<S> {
    const s = this.clone();
    s.readOnly = true;
    s.label = `r${this.revision}`;
    s._snapFrom = this;
    s._snapLog = this.log.length;
    return s;
  }
  /** what happened since a snapshot of this module, by function and by pass */
  diff(snap: Module<S>): Diff {
    if (!snap || snap._snapFrom !== this) throw new TypeError('diff(…) takes a snapshot of this module (module.snapshot())');
    const events = this.log.slice(snap._snapLog);
    const lines: string[] = [];
    for (const f of this.fns) {
      const before = snap._fns.has(f.name) ? snap.fn(f.name).size : 0;
      const mine = events.filter(e => e.fn === f.name && e.what !== 'block');
      if (!mine.length) continue;
      lines.push(`${f.name}  ${before} -> ${f.size} values`);
      const by = new Map<string, Map<string, number>>();
      for (const e of mine) {
        const m = by.get(e.by) ?? new Map<string, number>();
        m.set(e.what, (m.get(e.what) ?? 0) + 1);
        by.set(e.by, m);
      }
      for (const [who, m] of by) lines.push(`  ${who}: ${[...m].map(([w, n]) => `${w} ${n}`).join(', ')}`);
    }
    const text = lines.join('\n');
    return {
      events,
      toString: () => text,
      print() {
        print(text);
        return this;
      },
    };
  }
  /**
   * take another module's functions, or only the named ones, each in place of the function of its name (tk.choose
   * keeps the winner this way)
   */
  adopt(other: Module<S>, names?: string[]): this {
    this._writable();
    if (names) {
      const fns = names.map(n => other.fn(n));
      for (const f of fns) {
        this._fns.set(f.name, f);
        f.module = this;
        this.revision++;
        this.log.push({ fn: f.name, by: currentBy(), what: 'adopt' });
      }
      return this;
    }
    this._fns = new Map(other._fns);
    for (const f of this.fns) f.module = this;
    this.revision++;
    this.log.push({ fn: '*', by: currentBy(), what: 'adopt' });
    return this;
  }
  toString(): string {
    return this.fns.map(String).join('\n');
  }
  print(): this {
    print(String(this));
    return this;
  }
}

/**
 * with checks on, an analysis result that throws once its function has changed (Map, Set and arrays keep working); its
 * methods check again when called, so one taken out before a change (const { dominates } = …) throws after it too
 */
function guard<T>(res: T, check: () => void): T {
  if (!checks() || res === null || (typeof res !== 'object' && typeof res !== 'function')) return res;
  return new Proxy(res as T & object, {
    get(t, k) {
      check();
      const v = Reflect.get(t, k, t);
      return typeof v === 'function'
        ? (...a: unknown[]) => {
            check();
            return Reflect.apply(v, t, a);
          }
        : v;
    },
    apply(t, self, a) {
      check();
      return Reflect.apply(t as (...x: unknown[]) => unknown, self, a);
    },
  });
}
