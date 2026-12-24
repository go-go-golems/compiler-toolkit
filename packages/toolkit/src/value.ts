// Value mutation, use lists and provenance. Each edit updates its owning function.
import type { IR, Op } from './ir.ts';
import { FOLLOWING, typeOk } from './attributes.ts';
import type { Block, Fn, Module } from './function.ts';
import { makeBuilder } from './cursor.ts';
import type { Loc } from './cursor.ts';
import type { Applicable, AttrsOf, BuilderOf, OpNames, OpSpec, Shape, Trace, TraceRow, Val, ValOf } from './types.ts';
import { TkError, strict, checks, didYouMean, describe, print } from './diag.ts';
import { currentBy } from './context.ts';

const fmt = (x: unknown): string => (typeof x === 'string' ? JSON.stringify(x) : String(x));

/** who did what to a value */
interface HistoryEntry {
  by: string;
  what: string;
}

// ------------------------------------------------------------------ values
const valueWhat = (t: Value<any>): string => `${t.op.ir.name} value ${t.ref} (${t.op.name})`;

export function newValue(op: Op, fields: Record<string, unknown>): Value<any> {
  const raw = Object.create(op.proto);
  Object.assign(
    raw,
    {
      id: 0,
      op,
      args: [],
      attrs: {},
      uses: [],
      block: null,
      fn: null,
      targets: null,
      regions: null,
      incomingBlocks: null,
      edgeArgc: null,
      name: null,
      loc: null,
      _origin: [],
      _history: [],
      _erased: false,
      _cloneOf: null,
      _type: undefined,
      _useAt: [],
      _useSlot: [],
    },
    fields,
  );
  return strict(raw, valueWhat);
}

/**
 * Use lists with O(1) removal (CTK-JS-016 design-doc/01 §6.1 T4): each argument slot of a user remembers where its use
 * sits in the argument's `uses` (`_useAt`), and each entry of `uses` which slot of its user it is (`_useSlot`). Removing
 * a use moves the last entry into its place, so `uses` is in no particular order (toolkit 0.3.0).
 */
export function addUse(v: Value<any>, user: Value<any>, slot: number): void {
  user._useAt[slot] = v.uses.length;
  v.uses.push(user);
  v._useSlot.push(slot);
}
/** remove the use of `user`'s argument `slot` (still `user.args[slot]`) from that argument's use list */
export function removeUse(user: Value<any>, slot: number): void {
  const v = user.args[slot];
  const k = user._useAt[slot];
  if (checks() && (v.uses[k] !== user || v._useSlot[k] !== slot))
    throw new TkError(`${user.ref} (${user.kind}): its use of ${v.ref} at argument ${slot} is not where it was recorded`);
  const last = v.uses.length - 1;
  if (k !== last) {
    const u = v.uses[last],
      s = v._useSlot[last];
    v.uses[k] = u;
    v._useSlot[k] = s;
    u._useAt[s] = k;
  }
  v.uses.pop();
  v._useSlot.pop();
}
/** a terminator's edges in its block counted in (d = 1) or out (d = -1) of its targets' predecessors (T1) */
export function countEdges(t: Value<any>, d: 1 | -1): void {
  const from = t.block;
  if (!from || !t.targets) return;
  for (const to of t.targets) countEdge(from, to, d);
}
export function countEdge(from: Block<any>, to: Block<any>, d: 1 | -1): void {
  const n = (to._predEdges.get(from) ?? 0) + d;
  if (n > 0) to._predEdges.set(from, n);
  else to._predEdges.delete(from);
}
/** remove the uses of `user`'s arguments from `from` on (before the arguments array changes shape) */
export function removeUsesFrom(user: Value<any>, from: number): void {
  for (let i = from; i < user.args.length; i++) removeUse(user, i);
}
/** add the uses of `user`'s arguments from `from` on (after the arguments array changed shape) */
export function addUsesFrom(user: Value<any>, from: number): void {
  user._useAt.length = user.args.length;
  for (let i = from; i < user.args.length; i++) addUse(user.args[i], user, i);
}

/**
 * A value: an instance of an op, in a function's block or in a free expression graph. Values are made by builders,
 * never with `new`. Its type parameters are its IR's shape and its attributes; v.is('const') narrows it to that op's
 * value, whose attributes are typed fields (and v.attrs typed).
 */
export class Value<S extends Shape = any, A extends object = { [name: string]: any }> {
  /** the result's number; null for a value without a result (a terminator, a store) */
  declare id: number | null;
  declare op: Op;
  declare args: Val<S>[];
  declare attrs: A;
  /** the values that use this one, in no particular order (a value used twice by one user is listed twice) */
  declare uses: Val<S>[];
  declare block: Block<S> | null;
  declare fn: Fn<S>;
  /** a terminator's targets */
  declare targets: Block<S>[] | null;
  /** the bodies this value owns (tk.frag.regions), each a block whose `owner` is this value */
  declare regions: Block<S>[] | null;
  /** a phi's incoming blocks, one per argument */
  declare incomingBlocks: Block<S>[] | null;
  /** tk.frag.edges: how many of the arguments go to each target */
  declare edgeArgc: number[] | null;
  declare name: string | null;
  declare loc: Loc | null;
  declare _origin: unknown[];
  declare _history: HistoryEntry[];
  declare _erased: boolean;
  declare _cloneOf: Value<any> | null;
  /** the type, once known (see `type`) */
  declare _type: unknown;
  /** per argument slot: where this value's use of it sits in that argument's `uses` (addUse) */
  declare _useAt: number[];
  /** per entry of `uses`: which argument slot of its user it is */
  declare _useSlot: number[];
  get kind(): OpNames<S> {
    return this.op.name as OpNames<S>;
  }
  get spec(): OpSpec {
    return this.op.spec;
  }
  get ir(): IR<S> {
    return this.op.ir;
  }
  /** no effect and not a terminator: removable when unused, movable; with regions, nothing in them has an effect */
  get pure(): boolean {
    if (this.op.spec.effect || this.op.spec.terminator || this.op.name === 'phi' || this.op.name === 'arg') return false;
    return !this.regions || this.regions.every(r => r._values.every(v => v.pure || v.kind === 'arg' || v.kind === 'yield'));
  }
  /** the type of the result: what the op's `type` says, computed once; a parameter's is given (typed) */
  get type(): any {
    if (this._type === undefined) {
      const t = this.op.spec.type;
      this._type = typeof t === 'function' ? t(this as any) : t;
    }
    return this._type;
  }
  /** give a parameter its type, once: the types of the values that use it are computed from it */
  typed(t: unknown): this {
    this.fn._writable();
    if (t === this._type) return this;
    if (this._type !== undefined)
      throw new TkError(`${this.ref} (${this.kind}) has the type ${fmt(this._type)} already: typed(${fmt(t)}) cannot change it`);
    this._type = t;
    const by = currentBy();
    this._history.push({ by, what: `type set to ${fmt(t)}` });
    this.fn._log(by, 'set-type', this);
    return this;
  }
  /** does this value define a result? (terminators, stores and the like do not, and take no id) */
  get hasResult(): boolean {
    return this.id !== null;
  }
  get ref(): string {
    return this.name === null && this.id === null ? this.kind : '%' + (this.name ?? this.id);
  }
  /** the value after this one in its block; null for the last, or for a value in no block (0.3.0) */
  get next(): Val<S> | null {
    const b = this.block;
    if (!b) return null;
    const k = b._indexOf(this);
    return (b._values[k + 1] as Val<S> | undefined) ?? null;
  }
  get erased(): boolean {
    return this._erased;
  }
  arg(i: number): Val<S> {
    if (!(i >= 0 && i < this.args.length))
      throw new TypeError(`${this.ref} (${this.kind}) has ${this.args.length} args: arg(${i}) does not exist`);
    return this.args[i];
  }
  /** v.is('const'), v.is('const', { value: 2 }); narrows v to a value of that op */
  is<K extends OpNames<S>>(kind: K, attrs?: Partial<AttrsOf<S, K>>): this is ValOf<S, K> {
    if (this.op.name !== kind) {
      if (!this.ir.ops().has(kind))
        throw new TypeError(`is('${kind}'): ${this.ir.name} has no op '${kind}'${didYouMean(kind, this.ir.complete().map(op => op.name))}`);
      return false;
    }
    if (attrs)
      for (const k of Object.keys(attrs))
        if ((this.attrs as Record<string, unknown>)[k] !== (attrs as Record<string, unknown>)[k]) return false;
    return true;
  }
  named(n: string | null): this {
    this.name = n;
    return this;
  }
  /** replace every use with x (a value, or a function of a builder placed before this value); then erase this */
  replaceWith(x: Value<S> | ((b: BuilderOf<S>) => Value<S>)): Val<S> {
    const fn = this.fn;
    fn._writable();
    if (this._erased) throw new TkError(`${this.ref} (${this.kind}) was erased: it cannot be replaced`);
    const by = currentBy();
    const r: unknown =
      typeof x === 'function' ? x(makeBuilder(this.ir, fn, this.block, { before: this, origin: [this], by })) : x;
    if (!(r instanceof Value))
      throw new TypeError(`replaceWith(…) needs a value or a function returning one, got ${describe(r)}`);
    if (r.fn !== fn) throw new TkError(`replaceWith: ${r.ref} belongs to ${r.fn.name}, not ${fn.name}`);
    if (r === this) return r as Val<S>;
    for (const u of [...this.uses]) u._swapArg(this, r);
    for (const a of FOLLOWING) if (a.has(this) && !a.has(r)) a.set(r, a.get(this));
    if (this.name && !r.name) r.name = this.name; // a name belongs to what the value computes
    if (fn.root === this) fn.root = r;
    this._detach(by, `replaced by ${r.ref}`);
    fn._log(by, 'replace', this);
    return r as Val<S>;
  }
  /** every use of this value reads x instead; this value stays, unused, for dce (replaceWith erases it at once) */
  replaceUses(x: Value<S>): this {
    const fn = this.fn;
    fn._writable();
    if (!(x instanceof Value)) throw new TypeError(`replaceUses(…) needs a value, got ${describe(x)}`);
    if (x.fn !== fn) throw new TkError(`replaceUses: ${x.ref} belongs to ${x.fn.name}, not ${fn.name}`);
    if (x === this || !this.uses.length) return this;
    const by = currentBy();
    for (const u of [...this.uses]) u._swapArg(this, x);
    this._history.push({ by, what: `uses moved to ${x.ref}` });
    fn._log(by, 'replace-uses', this);
    return this;
  }
  /** remove a value nothing uses */
  erase(): void {
    const fn = this.fn;
    fn._writable();
    if (this._erased) return;
    if (this.uses.length) {
      const users = this.uses.map(
        u => (u.op.terminator ? u.kind : `${u.ref} (${u.kind})`) + (u.block ? ` in ${u.block.name}` : ''),
      );
      const n = this.uses.length;
      throw new TkError(
        `cannot erase ${this.ref} (${this.kind}): ${n === 1 ? '1 use remains' : `${n} uses remain`} ` +
          `(${users.join(', ')}): replaceWith(…) first`,
      );
    }
    const by = currentBy();
    this._detach(by, 'erased');
    fn._log(by, 'erase', this);
  }
  /**
   * move to a block: before its terminator (or last, while it has none), or at { before: value } of that block. With
   * { before }, the block may be the value's own (a move within the block).
   */
  moveTo(block: Block<S>, at: { before?: Value<S> } = {}): this {
    const fn = this.fn;
    fn._writable();
    if (block.fn !== fn) throw new TkError(`moveTo: block ${block.name} is in ${block.fn.name}, not ${fn.name}`);
    const before = at.before;
    if (before !== undefined && (!(before instanceof Value) || before.block !== block))
      throw new TkError(`moveTo: ${describe(before)} is not a value of block ${block.name}`);
    if (before === this) return this;
    if (this.block === block && before === undefined) return this;
    const from = this.block!;
    if (this.targets) countEdges(this, -1);
    from._values.splice(from._indexOf(this), 1);
    const t = before ?? block.terminator;
    if (t) block._values.splice(t === block.terminator ? block._values.length - 1 : block._indexOf(t), 0, this);
    else block._values.push(this);
    this.block = block;
    if (this.targets) countEdges(this, 1);
    const by = currentBy();
    this._history.push({ by, what: `moved to ${block.name}` });
    fn._log(by, 'move', this);
    return this;
  }
  /** set an attribute (undefined removes an optional one), checked against the op's attrs */
  setAttr(name: string, v: unknown): this {
    this.fn._writable();
    const names = this.op.attrNames;
    if (!names.includes(name))
      throw new TypeError(
        `${this.kind} has no attr '${name}'${didYouMean(name, names)} (attrs: ${names.join(', ') || 'none'})`,
      );
    const t = this.op.attrs[name];
    if (v === undefined ? !t.endsWith('?') : !typeOk(t, v))
      throw new TypeError(`${this.kind}.${name} is ${t}, got ${describe(v)}`);
    if (v === undefined) delete (this.attrs as Record<string, unknown>)[name];
    else (this.attrs as Record<string, unknown>)[name] = v;
    const by = currentBy();
    this._history.push({ by, what: `attr ${name} set` });
    this.fn._log(by, 'set-attr', this);
    return this;
  }
  setArg(i: number, v: Value<S>): this {
    this.fn._writable();
    this.arg(i);
    removeUse(this, i);
    this.args[i] = v as Val<S>;
    addUse(v, this, i);
    const by = currentBy();
    this._history.push({ by, what: `arg ${i} set to ${v.ref}` });
    this.fn._log(by, 'set-arg', this);
    return this;
  }
  swapArgs(): this {
    this.fn._writable();
    if (this.args.length !== 2)
      throw new TypeError(`swapArgs: ${this.ref} (${this.kind}) has ${this.args.length} args, not 2`);
    removeUsesFrom(this, 0);
    this.args.reverse();
    addUsesFrom(this, 0);
    const by = currentBy();
    this._history.push({ by, what: 'args swapped' });
    this.fn._log(by, 'set-arg', this);
    return this;
  }
  /** a free expression: run a pass on the graph this value is the root of; returns the (possibly new) root */
  apply(pass: Applicable): Val<S> {
    if (!this.fn.expr)
      throw new TypeError(`${this.ref} is in function ${this.fn.name}: apply passes to the function or module`);
    this.fn.root = this;
    applyPass(pass, this.fn);
    return this.fn.root as Val<S>;
  }
  /** the values (or source records) this value was made from */
  origin(): Val<any>[] {
    return [...this._origin] as Val<any>[];
  }
  /** who did what to this value */
  history(): string[] {
    return this._history.map(e => (e.what === 'created' ? `created by ${e.by}` : `${e.by}: ${e.what}`));
  }
  trace(): Trace {
    return trace(this);
  }
  _swapArg(old: Value<any>, nu: Value<any>): void {
    for (let i = 0; i < this.args.length; i++)
      if (this.args[i] === old) {
        removeUse(this, i);
        this.args[i] = nu as Val<S>;
        addUse(nu, this, i);
      }
  }
  _detach(by: string, why: string): void {
    removeUsesFrom(this, 0);
    if (this.targets) countEdges(this, -1);
    if (this.block) this.block._values.splice(this.block._indexOf(this), 1);
    else if (this.fn.expr) this.fn._exprValues.splice(this.fn._exprValues.indexOf(this), 1);
    this._erased = true;
    this._history.push({ by, what: why });
    // what a value owns goes with it, last first
    for (const r of this.regions ?? []) for (const v of r.values().reverse()) if (!v._erased) v._detach(by, why);
  }
  /** a free expression as a tree; a value in a function as an instruction, followed by its regions */
  toString(): string {
    return this.regions ? this.head + this.regions.map(regionText).join('') : this.head;
  }
  /** the instruction without its regions: one line */
  get head(): string {
    if (this.fn && this.fn.expr) {
      const attrs = this.op.attrNames.map(k => fmt((this.attrs as Record<string, unknown>)[k]));
      if (!this.args.length) return attrs.length ? `${this.kind} ${attrs.join(' ')}` : this.kind;
      return `${this.kind}(${[...this.args.map(a => String(a)), ...attrs].join(', ')})`;
    }
    if (this.op.spec.format) {
      // an op that prints itself: format(value) gives the text after '=' (or the whole line, without a result)
      const body = this.op.spec.format(this as any);
      return this.hasResult ? `${this.ref} = ${body}` : body;
    }
    let parts: string[];
    if (this.incomingBlocks) {
      const inc = this.incomingBlocks;
      parts = [`[${this.args.map((a, i) => `${inc[i].name}: ${a.ref}`).join(', ')}]`];
    } else {
      const own = this.edgeArgc ? this.args.length - this.edgeArgc.reduce((a, b) => a + b, 0) : this.args.length;
      parts = this.args.slice(0, own).map(a => a.ref);
      const at = this.attrs as Record<string, unknown>;
      const names = this.op.attrNames.filter(k => at[k] !== undefined);
      if (names.length === 1 && this.op.attrNames.length === 1) parts.push(fmt(at[names[0]]));
      else for (const k of names) parts.push(`${k}=${fmt(at[k])}`);
    }
    if (this.targets) {
      const argc = this.edgeArgc;
      let at = this.args.length - (argc ? argc.reduce((a, b) => a + b, 0) : 0);
      parts.push(
        ...this.targets.map((t, k) => {
          if (!argc) return t.name;
          const xs = this.args.slice(at, (at += argc[k]));
          return `${t.name}(${xs.map(x => x.ref).join(', ')})`;
        }),
      );
    }
    const body = parts.length ? `${this.kind} ${parts.join(', ')}` : this.kind;
    return this.hasResult ? `${this.ref} = ${body}` : body;
  }
  print(): this {
    print(String(this));
    return this;
  }
}

const regionText = (r: Block<any>): string => {
  const lines = r._values.filter(v => v.kind !== 'arg').map(v => '\n  ' + String(v).replace(/\n/g, '\n  '));
  return ` {${r.params.length ? ` (${r.params.map(p => p.ref).join(', ')}):` : ''}${lines.join('')}\n}`;
};

/** run anything with applyTo(target) on a module, a function or an expression graph */
export function applyPass(pass: Applicable, target: Module<any> | Fn<any>): unknown {
  if (!pass || typeof pass.applyTo !== 'function')
    throw new TypeError(`apply(…) takes a pass (tk.pass, tk.seq, a lowering, …), got ${describe(pass)}`);
  return pass.applyTo(target);
}

/** the chain of values (and the source) a value came from, newest first; clones are the same entity */
export function trace(v: Value<any>): Trace {
  const rows: TraceRow[] = [];
  const seen = new Set<Value<any>>();
  let cur: Value<any> | null = v;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const text = cur.head;
    let events = [...cur._history];
    let base: Value<any> = cur;
    while (base._cloneOf) {
      base = base._cloneOf;
      seen.add(base);
      events = [...base._history, ...events];
    }
    const how: string[] = [];
    for (const e of events) {
      // building is the default; being replaced or erased is what the row above already shows
      if (e.by === 'build' || e.what === 'erased' || e.what.startsWith('replaced by')) continue;
      const s = e.what === 'created' ? e.by : `${e.by}: ${e.what}`;
      if (how[how.length - 1] !== s) how.push(s);
    }
    rows.push({ ir: cur.ir.name, text, how: how.join('; ') });
    if (!base._origin.length && base.loc) rows.push({ ir: 'source', text: base.loc.text, how: base.loc.where });
    cur = (base._origin[0] as Value<any> | undefined) ?? null;
  }
  return traceOf(rows);
}

export function traceOf(rows: TraceRow[]): Trace {
  const w = Math.max(...rows.map(r => r.text.length));
  const text = rows.map(r => `${r.ir.padEnd(7)} ${r.text.padEnd(w)}   ${r.how}`.trimEnd()).join('\n');
  return {
    rows,
    toString: () => text,
    print() {
      print(text);
      return this;
    },
  };
}
