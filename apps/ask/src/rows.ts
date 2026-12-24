// rows.ts — the rows IR: what happens to one row. A function takes a row of a table, list or group and decides what
// becomes of it. `main` says which functions run over which rows, one loop after the other.
//
// The IR has two halves. In the first a function asks and gets its answer on the spot:
//
//     %a = ask angry(%b)
//
// cut.ts turns that into the second half, where a function never waits. It writes down what the row will need later in
// a line of a ledger, says what it waits for and which function goes on from there, and returns:
//
//     %i = line · save … · request %i, angry(%b) then reviews.2 · ret
//
// Both halves have an eval, so a program can run in JavaScript before and after the cut (`Machine` below). That is how
// the cut is tested without the code generator, and how the code generator is tested without the cut.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V, FnOf, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { Agg, Expr, SqlType, Table, Value } from './model.ts';
import { aggregate, keyText } from './plan.ts';
import type { Data } from './plan.ts';
import { SCALARS, order } from './scalar.ts';
import { show } from './expr.ts';

/** What a value of the IR is: a column's value, a row (null: no row), or a line of a ledger. */
export type RowType = SqlType | 'row' | 'line';
export interface Field {
  readonly id: string;
  readonly type: RowType;
}
export interface TableRows {
  readonly kind: 'table';
  readonly id: string;
  readonly table: Table;
}
/**
 * Rows a function wrote down for a later loop, in order. Its first `keys` fields are what it is sorted or looked up
 * by. After the cut a list whose rows had to wait is a ledger: `slots` holds what a line carries, and `at` says in
 * which slot each field ends up.
 */
export interface List {
  readonly kind: 'list';
  readonly id: string;
  fields: readonly Field[];
  keys: number;
  slots?: readonly RowType[];
  at?: ReadonlyMap<string, number>;
}
export interface Groups {
  readonly kind: 'groups';
  readonly id: string;
  keys: readonly Field[];
  readonly aggs: readonly Agg[];
}
/**
 * `count` rows may pass, or `count` for each key. `waits`: rows ask between their seat and their `take`, so that
 * others may have to wait for a seat to become free.
 */
export interface SeatRows {
  readonly kind: 'seats';
  readonly id: string;
  readonly count: number;
  keys: readonly Field[];
  readonly waits: boolean;
}
export type Source = TableRows | List | Groups;

export const ARG = tk.attr<RowType>('rows.arg-type', { follows: 'replace' });
/** The type of a value. */
export function typeOf(v: V): RowType {
  if (v.kind === 'param') return v.fn.meta.params[v.attrs.index];
  if (v.kind === 'arg') return ARG.get(v)!;
  return v.attrs.type ?? (v.kind === 'fresh' || v.kind === 'near' || v.kind === 'past' ? 'boolean' : v.kind === 'line' ? 'line' : 'row');
}

const refs = (vs: readonly V[]) => vs.map(v => v.ref).join(', ');
const keyed = (v: V) => (v.args.length ? ` [${refs(v.args)}]` : '');
const calcText = (v: V): string => {
  const names = v.args.map((a: V, i: number) => [String.fromCharCode(97 + i), a.ref] as const);
  const text = show({ kind: 'call', fn: v.attrs.what, type: v.attrs.type, args: names.map(([id]) => ({ kind: 'col', id: `§${id}`, type: 'text' }) as Expr) });
  return text.replace(/§(\w)/g, (_, id) => names.find(n => n[0] === id)![1]);
};
const constText = ({ value }: { value: Value }) => (typeof value === 'string' ? `'${value}'` : String(value ?? 'null').toLowerCase());
const line = (v: V) => v.args[0].ref;
const goesOn = (v: V) => ` then ${v.attrs.then}`;

const define = () => tk
  .ir('rows')
  .use(tk.frag.edges)
  .doc({ summary: 'What happens to one row: reads, conditions, questions, and what is kept for later.' })
  .op('const', { attrs: { value: 'any', type: 'str' }, eval: (_, { value }) => value, format: v => `const ${constText(v.attrs as any)}` })
  .op('get', {
    args: 1, attrs: { on: 'any', at: 'str', type: 'str' },
    eval: ([row], { on, at }, m: Machine) => m.get(on, row, at),
    format: v => `get ${v.attrs.on.id}.${v.attrs.at.replace(`${v.attrs.on.id}.`, '')} of ${v.args[0].ref}`,
  })
  .op('calc', { args: '*', attrs: { what: 'str', type: 'str' }, eval: (xs, { what, type }) => SCALARS.get(what)!.eval(xs, type as SqlType), format: calcText })
  .op('find', {
    args: '*', attrs: { on: 'any' },
    eval: (key, { on }, m: Machine) => m.matches(on, key)[0] ?? null,
    format: v => `find ${v.attrs.on.id}${keyed(v)}`,
  })
  .op('add', {
    args: '*', attrs: { on: 'any' }, effect: 'write', result: false,
    eval: (xs, { on }, m: Machine) => void m.list(on).push(xs),
    format: v => `add ${v.attrs.on.id}${keyed(v)}`,
  })
  .op('group', {
    args: '*', attrs: { on: 'any' }, effect: 'write',
    eval: (key, { on }, m: Machine) => m.group(on, key).row,
    format: v => `group ${v.attrs.on.id}${keyed(v)}`,
  })
  .op('update', {
    args: '*', attrs: { on: 'any', agg: 'int' }, effect: 'write', result: false,
    eval: ([g, x], { agg }) => { g.given[agg].push(x ?? null); g.rows[agg]++; },
    format: v => `update ${v.args[0].ref}.${v.attrs.agg}, ${v.attrs.on.aggs[v.attrs.agg].fn}${v.args[1] ? ` ${v.args[1].ref}` : ''}`,
  })
  .op('fresh', {
    args: '*', attrs: { on: 'any' }, effect: 'write',
    eval: (key, { on }, m: Machine) => m.group(on, key).fresh,
    format: v => `fresh ${v.attrs.on.id}${keyed(v)}`,
  })
  .op('near', {
    args: '*', attrs: { on: 'any' }, effect: 'write',
    eval: (key, { on }, m: Machine) => m.near(on, key),
    format: v => `near ${v.attrs.on.id}${keyed(v)}`,
  })
  .op('past', { attrs: { on: 'any', count: 'int' }, effect: 'write', eval: (_, { on, count }, m: Machine) => m.past(on, count), format: v => `past ${v.attrs.count} of ${v.attrs.on.id}` })
  // turn: other rows may have overtaken this one while it asked. From here on they come in their order again. A row
  // that asks several times can have several turns, each with an order of its own.
  .op('turn', { attrs: { nth: 'int' }, effect: 'call', result: false, eval: () => {}, format: v => `turn ${v.attrs.nth}` })
  // seat: is there a seat for this row? yes, no
  .op('seat', {
    args: '*', attrs: { on: 'any' }, terminator: true,
    control: (key, _, m: Machine, v) => (m.seat(v.attrs.on, key) ? 0 : 1),
    format: v => `seat ${v.attrs.on.id}${v.own.length ? ` [${refs(v.own)}]` : ''} ? ${v.edges.map((e: { block: { name: string } }) => `${e.block.name}()`).join(', ')}`,
  })
  .op('take', { args: '*', attrs: { on: 'any' }, effect: 'write', result: false, eval: (key, { on }, m: Machine) => m.take(on, key), format: v => `take ${v.attrs.on.id}${keyed(v)}` })
  .op('leave', { args: '*', attrs: { on: 'any' }, effect: 'write', result: false, eval: (key, { on }, m: Machine) => m.leave(on, key), format: v => `leave ${v.attrs.on.id}${keyed(v)}` })
  .op('ask', { args: '*', attrs: { what: 'str', type: 'str' }, effect: 'call', eval: (xs, { what }, m: Machine) => m.ask(what, xs), format: v => `ask ${v.attrs.what}(${refs(v.args)})` })
  // each: run a function for each row of `on`, in order. In main that is a loop of the program, which ends early when
  // all seats of one of `until` are taken. `guess`: only the answers show how many rows it takes to fill them. Inside a
  // function (`keys` is given), the first `keys` arguments select the rows and the others are handed on. `left`: once
  // without a row if none matches. `where`: a function that says which matches count.
  .op('each', {
    args: '*', attrs: { on: 'any?', run: 'str', keys: 'int?', left: 'bool?', where: 'str?', until: 'any?', guess: 'bool?' }, effect: 'write', result: false,
    eval: (xs, a, m: Machine) => m.each(xs, a as Each),
    format: v => `each ${v.attrs.on ? v.attrs.on.id : 'one row'}${v.attrs.keys ? ` [${refs(v.args.slice(0, v.attrs.keys))}]` : ''}${v.attrs.where ? ` where ${v.attrs.where}` : ''} → ${v.attrs.run}(${refs(v.args.slice(v.attrs.keys ?? 0))})${v.attrs.left ? ' or once alone' : ''}${v.attrs.until ? ` until ${v.attrs.until.map((s: SeatRows) => s.id).join(' or ')} is full` : ''}${v.attrs.guess ? ', one at a time' : ''}`,
  })
  .op('open', { attrs: { on: 'any' }, effect: 'write', result: false, eval: (_, { on }, m: Machine) => m.open(on), format: v => `open ${v.attrs.on.id}` })
  .op('index', { attrs: { on: 'any' }, effect: 'write', result: false, eval: (_, { on }, m: Machine) => m.index(on), format: v => `index ${v.attrs.on.id}` })
  .op('sort', { attrs: { on: 'any', desc: 'any' }, effect: 'write', result: false, eval: (_, { on, desc }, m: Machine) => m.sort(on, desc), format: v => `sort ${v.attrs.on.id}` })
  // ---- after the cut
  .op('line', { attrs: { on: 'any' }, effect: 'write', eval: (_, { on }, m: Machine) => m.line(on), format: v => `line in ${v.attrs.on.id}` })
  .op('save', { args: 2, attrs: { slot: 'int' }, effect: 'write', result: false, eval: ([l, x], { slot }) => { l.slots[slot] = x; }, format: v => `save ${line(v)}.${v.attrs.slot}, ${v.args[1].ref}` })
  .op('load', { args: 1, attrs: { slot: 'int', type: 'str' }, eval: ([l], { slot }) => l.slots[slot], format: v => `load ${line(v)}.${v.attrs.slot}` })
  .op('answer', { args: 1, attrs: { type: 'str' }, eval: ([l]) => l.answer, format: v => `answer ${line(v)}` })
  .op('request', { args: '*', attrs: { what: 'str', then: 'str', type: 'str' }, effect: 'call', result: false, eval: ([l, ...xs], { what, then }, m: Machine) => m.request(l, what, xs, then), format: v => `request ${line(v)}, ${v.attrs.what}(${refs(v.args.slice(1))})${goesOn(v)}` })
  .op('stand', { args: '*', attrs: { on: 'any', then: 'str', out: 'str?' }, effect: 'call', result: false, eval: ([l, ...key], { on, then, out }, m: Machine) => m.stand(l, on, key, then, out), format: v => `stand ${line(v)}, ${v.attrs.on.id}${v.args.length > 1 ? ` [${refs(v.args.slice(1))}]` : ''}${goesOn(v)}${v.attrs.out ? ` or ${v.attrs.out}` : ''}` })
  .op('wait', { args: 1, attrs: { nth: 'int', then: 'str' }, effect: 'call', result: false, eval: ([l], { nth, then }, m: Machine) => m.wait(l, nth, then), format: v => `wait ${line(v)}, turn ${v.attrs.nth}${goesOn(v)}` })
  .op('confirm', { args: 1, attrs: { on: 'any', then: 'str' }, effect: 'call', result: false, eval: ([l], { then }, m: Machine) => m.confirm(l, then), format: v => `confirm ${line(v)}, ${v.attrs.on.id}${goesOn(v)}` })
  .op('keep', { args: 1, effect: 'write', result: false, eval: ([l]) => { l.kept = l.done = true; }, format: v => `keep ${line(v)}` })
  .op('close', { args: 1, effect: 'write', result: false, eval: ([l]) => { l.done = true; }, format: v => `close ${line(v)}` });

export const rows = define();
export type RowsModule = ModuleOf<typeof rows>;
export type RowsFn = FnOf<typeof rows>;

const docs: Record<string, string> = {
  const: 'A constant.', get: 'A column of a row. NULL if there is no row.', calc: 'An operator or function that costs nothing.',
  find: 'The row with this key, or none.', add: 'Write the row down for a later loop.', group: 'The group with this key, made if it is new.',
  update: 'Count a value in one of the group’s aggregates.', fresh: 'Is this key new?', near: 'Is the row among the first, or equal to the last of them?',
  past: 'Have that many rows come before this one?', turn: 'Rows come in their order again from here on.',
  seat: 'Is there still a seat for this row: yes, no.', take: 'Use up the row’s seat: it is one of the rows that pass.', leave: 'Give the seat back: the row did not pass.',
  ask: 'Call a slow function.', each: 'Run a function for each row.', open: 'Start with no groups.', index: 'Make the list searchable by its key.', sort: 'Sort the list by its key.',
  line: 'A new line in the ledger, for a row that has to wait.', save: 'Write a value into the line.', load: 'Read it back.', answer: 'The answer the line waited for.',
  request: 'Ask, and go on with another function once the answer is there.', stand: 'Go on with another function once there is a seat. With a third one, or not at all, if all are used up.',
  wait: 'Go on once every row before this one is decided.', confirm: 'Go on once it is certain that the row is among the first.',
  keep: 'The row is done, and its line stays for a later loop.', close: 'The row is done.',
};
for (const [name, summary] of Object.entries(docs)) rows.ops().get(name).doc({ summary });

/** Reads that always give the same, however often and wherever they are done: tables and finished lists never change. */
const PURE = new Set(['const', 'get', 'calc', 'find', 'load', 'answer']);
export const isPure = (v: V) => PURE.has(v.kind);

/** Two equal reads become one, if the first is always done before the second. */
export const share = tk
  .pass('share')
  .doc({ summary: 'Read a column once where the program reads it twice.' })
  .needs({ dom: tk.std.dominators })
  .run((fn, { dom }) => {
    (function visit(block: any, before: Map<string, V>): void {
      const seen = new Map(before);
      for (const v of block.values() as V[]) {
        if (!isPure(v)) continue;
        const { on, ...rest } = v.attrs;
        const key = JSON.stringify([v.kind, on?.id, rest, v.args.map((a: V) => a.ref)]);
        const old = seen.get(key);
        if (old) v.replaceWith(old);
        else seen.set(key, v);
      }
      for (const child of dom.children(block)) visit(child, seen);
    })(fn.entry, new Map());
  });
export const tidy = tk.seq(share, tk.std.dce);

// ---------------------------------------------------------------- running a program in JavaScript
interface Each {
  readonly on?: Source;
  readonly run: string;
  readonly keys?: number;
  readonly left?: boolean;
  readonly where?: string;
  readonly until?: readonly SeatRows[];
  readonly guess?: boolean;
}
interface Line {
  /** its place in the ledger: rows in their order */
  readonly no: number;
  readonly slots: any[];
  answer: Value;
  /** the turn it waits for, and how it goes on then */
  turn?: { readonly nth: number; readonly then: string };
  /** how many turns it has had */
  turns: number;
  kept: boolean;
  done: boolean;
}
interface Group {
  readonly key: Value[];
  readonly given: Value[][];
  readonly rows: number[];
}
interface Taken {
  taken: number;
  live: number;
  readonly standing: { line: Line; then: string; out?: string }[];
}

/**
 * What the IR's operations mean. Before the cut every question is answered on the spot. After it, questions collect in
 * `pending`, and when no row can go on, `choose` says which of them is answered next.
 */
export class Machine {
  declare readonly module: RowsModule;
  declare readonly data: Data;
  declare readonly answer: (fn: string, args: readonly Value[]) => Value;
  declare readonly choose: (n: number) => number;
  readonly fuel = 1e12;
  readonly answers = new Map<string, Value>();
  private readonly lists = new Map<string, any[]>();
  private readonly groups = new Map<string, Map<string, Group>>();
  private readonly found = new Map<string, Map<string, any[]>>();
  /** in the order in which rows take them */
  private readonly seats = new Map<string, { readonly count: number; readonly of: Map<string, Taken> }>();
  private readonly last = new Map<string, { n: number; key: string; full?: boolean }>();
  private readonly pending = new Map<string, { fn: string; args: Value[]; lines: { line: Line; then: string }[] }>();
  private readonly ready: { line: Line; then: string }[] = [];
  /** the lines of the loop that runs */
  private ledger: Line[] | null = null;
  /** the most turns a row of this program waits for */
  private turns = 0;

  constructor(module: RowsModule, data: Data, answer: Machine['answer'], choose: Machine['choose'] = () => 0) {
    this.module = module;
    this.data = data;
    this.answer = answer;
    this.choose = choose;
  }
  private call(fn: string, args: readonly unknown[]): any { return this.module.run(fn, args as any[], this as any); }

  list(l: List): any[] {
    let xs = this.lists.get(l.id);
    if (!xs) this.lists.set(l.id, (xs = []));
    return xs;
  }
  private done = (l: List) => (l.slots ? this.list(l).filter((x: Line) => x.kept) : this.list(l));
  get(on: Source, row: any, at: string): Value {
    if (row === null) return null;
    if (on.kind === 'table') return row[on.table.columns.findIndex(c => c.name === at)];
    if (on.kind === 'list') return on.at ? row.slots[on.at.get(at)!] : row[on.fields.findIndex(f => f.id === at)];
    const key = on.keys.findIndex(k => k.id === at), agg = on.aggs.findIndex(a => a.id === at);
    return key >= 0 ? row.key[key] : aggregate(on.aggs[agg], row.given[agg], row.rows[agg]);
  }
  private fieldsOf = (l: List, row: any) => l.fields.slice(0, l.keys).map(f => this.get(l, row, f.id));
  matches(l: List, key: readonly Value[]): any[] {
    return key.includes(null) ? [] : this.found.get(l.id)!.get(keyText(key)) ?? [];
  }
  index(l: List): void {
    const by = new Map<string, any[]>();
    for (const row of this.done(l)) {
      const key = keyText(this.fieldsOf(l, row));
      by.set(key, [...(by.get(key) ?? []), row]);
    }
    this.found.set(l.id, by);
  }
  sort(l: List, desc: readonly boolean[]): void {
    const keyed = this.done(l).map(row => ({ row, key: this.fieldsOf(l, row) }));
    keyed.sort((a, b) => {
      for (let i = 0; i < desc.length; i++) { const c = order(a.key[i], b.key[i]); if (c) return desc[i] ? -c : c; }
      return 0;
    });
    this.lists.set(l.id, keyed.map(k => k.row));
  }
  open(g: Groups): void {
    this.groups.set(g.id, new Map());
    if (!g.keys.length) this.group(g, []);
  }
  group(g: Groups, key: Value[]): { row: Group; fresh: boolean } {
    const all = this.groups.get(g.id)!, text = keyText(key), old = all.get(text);
    if (old) return { row: old, fresh: false };
    const row: Group = { key, given: g.aggs.map(() => []), rows: g.aggs.map(() => 0) };
    all.set(text, row);
    return { row, fresh: true };
  }
  past(s: SeatRows, count: number): boolean {
    const n = this.last.get(`${s.id} past`)?.n ?? 0;
    this.last.set(`${s.id} past`, { n: n + 1, key: '' });
    return n >= count;
  }
  near(s: SeatRows, key: Value[]): boolean {
    const text = keyText(key), l = this.last.get(s.id) ?? { n: 0, key: '' }, full = l.n >= s.count && l.key !== text;
    this.last.set(s.id, full ? { ...l, full } : { n: l.n + 1, key: text });
    return !full;
  }

  // ---- seats
  private at(s: SeatRows, key: readonly Value[]): Taken {
    let all = this.seats.get(s.id);
    if (!all) this.seats.set(s.id, (all = { count: s.count, of: new Map() }));
    let t = all.of.get(keyText(key));
    if (!t) all.of.set(keyText(key), (t = { taken: 0, live: 0, standing: [] }));
    return t;
  }
  seat(s: SeatRows, key: Value[]): boolean {
    const t = this.at(s, key);
    if (t.taken + t.live >= s.count) return false;
    t.live++;
    return true;
  }
  take(s: SeatRows, key: Value[]): void {
    const t = this.at(s, key);
    t.live--;
    if (t.taken++ >= s.count) throw new Error('taken without a seat');
    if (t.taken < s.count) return;
    // nobody else can pass: neither the rows that stand here nor, with no keys, any other that has not
    for (const { line: l, out } of t.standing.splice(0)) this.shut(l, out);
  }
  /** The row gets no seat. If it has others, `out` gives them back. */
  private shut(l: Line, out: string | undefined): void {
    if (out) this.call(out, [l]);
    else l.done = true;
  }
  leave(s: SeatRows, key: Value[]): void { this.at(s, key).live--; }

  // ---- lines
  line(l: List): Line {
    const x: Line = { no: this.list(l).length, slots: l.slots!.map(() => null), answer: null, turns: 0, kept: false, done: false };
    this.ledger = this.list(l);
    this.ledger.push(x);
    return x;
  }
  ask(fn: string, args: readonly Value[]): Value {
    const key = fn + keyText(args);
    if (!this.answers.has(key)) this.answers.set(key, this.answer(fn, args));
    return this.answers.get(key)!;
  }
  request(l: Line, fn: string, args: Value[], then: string): void {
    const key = fn + keyText(args);
    if (this.answers.has(key)) {
      l.answer = this.answers.get(key)!;
      this.ready.push({ line: l, then });
      return;
    }
    const p = this.pending.get(key) ?? { fn, args, lines: [] };
    p.lines.push({ line: l, then });
    this.pending.set(key, p);
  }
  stand(l: Line, s: SeatRows, key: Value[], then: string, out?: string): void {
    const t = this.at(s, key), after = t.standing.findIndex(x => x.line.no > l.no);
    if (t.taken >= s.count) this.shut(l, out);
    else t.standing.splice(after < 0 ? t.standing.length : after, 0, { line: l, then, out });
  }
  /**
   * A row that can have a seat now. Where a row needs seats of two kinds, those it takes first are handed out first:
   * whoever gets one may have to stand for the second kind before a row that comes later.
   */
  private seated(): { line: Line; then: string } | undefined {
    for (const s of this.seats.values()) for (const t of s.of.values()) {
      if (!t.standing.length || t.taken + t.live >= s.count) continue;
      t.live++;
      return t.standing.shift();
    }
    return;
  }
  wait(l: Line, nth: number, then: string): void {
    l.turn = { nth, then };
    this.turns = Math.max(this.turns, nth);
  }
  /** Without looking ahead, a row with a seat is certain to be among the first if it passes. */
  confirm(l: Line, then: string): void { this.call(then, [l]); }

  each(xs: readonly any[], a: Each): void {
    const { on, run, keys, left, where, until = [], guess = false } = a;
    if (keys !== undefined) { // inside a function: the matches of one row
      const rest = xs.slice(keys);
      let any = false;
      for (const row of keys ? this.matches(on as List, xs.slice(0, keys)) : this.done(on as List)) {
        if (where && this.call(where, [...rest, row]) !== true) continue;
        any = true;
        this.call(run, [...rest, row]);
      }
      if (left && !any) this.call(run, [...rest, null]);
      return;
    }
    const source = !on ? [null] : on.kind === 'table' ? this.data.get(on.table.name)! : on.kind === 'list' ? this.done(on) : [...this.groups.get(on.id)!.values()];
    this.ledger = null;
    const full = () => until.some(s => (this.last.has(s.id) ? this.last.get(s.id)!.full : (this.seats.get(s.id)?.of.get(keyText([]))?.taken ?? 0) >= s.count));
    for (const row of source) {
      if (full()) break;
      this.call(run, on ? [row] : []);
      this.settle(guess);
    }
    this.settle(true);
  }
  /** Let every row go on that can. With `all`, answer questions until no row waits. */
  private settle(all: boolean): void {
    for (;;) {
      const next = this.ready.shift() ?? this.seated() ?? this.first();
      if (next) { if (!next.line.done) this.call(next.then, [next.line]); continue; }
      if (!all || !this.pending.size) return;
      const [key, p] = [...this.pending][this.choose(this.pending.size)];
      this.pending.delete(key);
      if (p.lines.every(l => l.line.done)) continue;
      this.answers.set(key, this.answer(p.fn, p.args));
      for (const { line: l, then } of p.lines) { l.answer = this.answers.get(key)!; this.ready.push({ line: l, then }); }
    }
  }
  /** A row whose turn it is: every row before it had this turn already or is done. */
  private first(): { line: Line; then: string } | undefined {
    for (let nth = 1; nth <= this.turns; nth++) {
      const l = this.ledger?.find(x => !x.done && x.turns < nth);
      if (l?.turn?.nth !== nth) continue;
      l.turns = nth;
      return { line: l, then: l.turn.then };
    }
    return;
  }
}
/** Runs a program and gives the fields of its result list. */
export function runRows(module: RowsModule, data: Data, answer: Machine['answer'], choose?: Machine['choose']): { rows: Value[][]; asked: string[] } {
  const m = new Machine(module, data, answer, choose), result = module.meta.result as List;
  module.run('main', [], m as any);
  const rows_ = m.list(result).filter((l: any) => !result.slots || l.kept);
  return { rows: rows_.map(r => result.fields.map(f => m.get(result, r, f.id)).map(v => (typeof v === 'number' ? v + 0 : v))), asked: [...m.answers.keys()] };
}

/** A function's text, a line at a time, each with the place in the SQL text it comes from. */
export function lines(f: any): { text: string; from: string | null; head?: boolean }[] {
  const text = (v: V) => ({ text: `  ${String(v)}`, from: placeOf(v) });
  return tk.std.depthFirst<any>(f).rpo.flatMap((k: any, i: number) => [
    ...(i ? [{ text: `${k.name}${k.params.length ? `(${refs(k.params)})` : ''}:`, from: null, head: true }] : []),
    ...(k.values() as V[]).filter(v => v.kind !== 'arg').map(text),
  ]);
}
/** Where in the SQL text a value comes from: its own note, or that of the value it was made from. */
export function placeOf(v: V | undefined): string | null {
  for (let i = 0; v && i < 50; i++) {
    if (v.loc?.where) return v.loc.where;
    v = v.origin()[0] as V | undefined;
  }
  return null;
}
