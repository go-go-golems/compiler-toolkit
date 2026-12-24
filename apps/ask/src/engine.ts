// engine.ts — tables, slow functions, and queries that run. A program does everything it can and returns. The engine
// makes the calls it asks for, writes the answers into its memory and starts it again.
//
// Which rows may ask is decided in the program, by seats. How many calls are out at once, how many go into one batch,
// and whether an answer is known from an earlier query is decided here. Pausing is nothing but making no new calls,
// and saving a query is copying its memory.
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { mid } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Applicable } from '@go-go-golems/compiler-toolkit';
import { bind } from './bind.ts';
import { cut } from './cut.ts';
import { late } from './late.ts';
import { ERRORS, FINISHED, WAITING } from './layout.ts';
import type { Storage } from './layout.ts';
import { lower } from './lower.ts';
import { Memory, store } from './memory.ts';
import type { Line } from './memory.ts';
import { toMid } from './mid.ts';
import type { Compiled } from './mid.ts';
import type { Slow, SqlType, Table, Value } from './model.ts';
import { parse } from './parser.ts';
import { keyText, queryOf, tree } from './plan.ts';
import type { RowsModule, Source } from './rows.ts';

/** What a slow function is given besides its arguments. */
export interface Call {
  /** aborted when nobody needs the answer any more */
  readonly signal: AbortSignal;
}
export interface FunctionOptions {
  readonly args: readonly SqlType[];
  readonly returns: SqlType;
  /** gives the answer to one call. Never asked with a NULL: the answer is NULL then */
  readonly call?: (...args: any[]) => Value | Promise<Value>;
  /** instead of `call`: the answers to several calls at once, in their order */
  readonly batch?: (calls: readonly (readonly Value[])[], about: Call) => readonly Value[] | Promise<readonly Value[]>;
  /** how many calls go into a batch at most */
  readonly batchSize?: number;
  /** how many calls, or batches, are out at once */
  readonly atOnce?: number;
  /** what a call costs, compared with those of other functions, and how often a condition on it holds */
  readonly cost?: number;
  readonly holds?: number;
}
type Declared = Slow & FunctionOptions & { readonly atOnce: number; readonly batchSize: number };

/** A query that stopped before its end, as plain data. */
export interface Saved {
  readonly sql: string;
  /** of the program and the tables it reads: it can only go on with the same */
  readonly stamp: string;
  readonly memory: Uint8Array;
}
export interface RunOptions {
  /**
   * How many rows may ask although it is not certain yet that a LIMIT needs them. 0, the default: no call is ever
   * wasted. `likely`: as many as will probably be needed, going by how many have passed so far.
   */
  readonly lookAhead?: number | 'likely';
  /** told about every call, answer and piece of work, for those who want to watch */
  readonly observe?: (event: Event) => void;
}
export type Event = { readonly at: number } & (
  | { readonly kind: 'work'; readonly ms: number }
  | { readonly kind: 'call'; readonly id: number; readonly fn: string; readonly calls: readonly (readonly Value[])[] }
  | { readonly kind: 'answer'; readonly id: number; readonly values: readonly Value[] }
  | { readonly kind: 'dropped' | 'failed'; readonly id: number; readonly reason?: unknown }
  | { readonly kind: 'known'; readonly fn: string; readonly args: readonly Value[] }
  | { readonly kind: 'state'; readonly state: State }
);
/** `paused` also after a call failed: `error` says why, and `resume` asks again. */
export type State = 'running' | 'paused' | 'finished' | 'failed';

/** Rows of a table: objects by column name, or arrays in the order of the columns. */
export type Rows = readonly (Readonly<Record<string, Value>> | readonly Value[])[];
export type Row = Record<string, Value>;

export class Database {
  private readonly tables = new Map<string, Table>();
  private readonly functions = new Map<string, Declared>();
  private readonly rows = new Map<string, readonly (readonly Value[])[]>();
  /** tables as they lie in memory, by the names of those that one query reads together */
  private readonly stored = new Map<string, Storage>();
  /** answers, by function and arguments. A slow function is asked once for each. */
  readonly answers = new Map<string, Value>();

  table(name: string, columns: Readonly<Record<string, SqlType>>, rows: Rows): this {
    const id = name.toLowerCase(), names = Object.keys(columns);
    if (this.tables.has(id) || this.functions.has(id)) throw new Error(`there is already a ${name}`);
    const all = rows.map((row, i) => names.map((n, k): Value => {
      const v = (Array.isArray(row) ? row[k] : (row as Row)[n]) ?? null;
      check(v, columns[n], () => `${name}.${n} in row ${i + 1}`);
      return v;
    }));
    const facts = names.map((_, k) => {
      const seen = new Set<Value>();
      for (const row of all) seen.add(row[k]);
      return { nulls: seen.has(null), unique: !seen.has(null) && seen.size === all.length };
    });
    const having = (what: 'nulls' | 'unique') => new Set(names.filter((_, k) => facts[k][what]).map(n => n.toLowerCase()));
    this.tables.set(id, { name: id, columns: names.map(n => ({ name: n.toLowerCase(), type: columns[n] })), rows: all.length, unique: having('unique'), nulls: having('nulls') });
    this.rows.set(id, all);
    return this;
  }
  function(name: string, options: FunctionOptions): this {
    const id = name.toLowerCase();
    if (this.tables.has(id) || this.functions.has(id)) throw new Error(`there is already a ${name}`);
    if (!options.call === !options.batch) throw new Error(`${name} needs either call or batch`);
    this.functions.set(id, { cost: 1, holds: 0.5, atOnce: 4, batchSize: options.batch ? 10 : 1, ...options, name: id });
    return this;
  }
  functionNamed(name: string): Declared { return this.functions.get(name)!; }
  /** The tables that a program reads, and no others. */
  private storage(program: RowsModule): Storage {
    const read = new Set(program.fns.flatMap(f => f.values()).map(v => v.attrs.on as Source | undefined).flatMap(on => (on?.kind === 'table' ? [on.table.name] : [])));
    const names = [...this.tables.keys()].filter(n => read.has(n)), key = names.join();
    let s = this.stored.get(key);
    if (!s) this.stored.set(key, (s = store(names.map(n => this.tables.get(n)!), this.rows)));
    return s;
  }

  /** The stages from the text to the module. Asking for one runs those it needs, and each runs once. */
  compiler(sql: string) {
    const graph = tk.graph('ask')
      .doc({ summary: 'Compile SQL with slow functions to WebAssembly that can stop at every call.' })
      .node('source', () => sql)
      .node('catalog', () => ({ tables: this.tables, functions: this.functions }))
      .node('passes', (): Applicable => late)
      .node('syntax', ['source'], parse)
      .node('plan', ['syntax', 'catalog', 'source'], bind)
      .node('late', ['plan', 'passes'], (plan, passes) => plan.clone().apply(passes))
      .node('rows', ['late'], lower)
      .node('cut', ['late'], plan => lower(plan).apply(cut))
      .node('storage', ['cut'], program => this.storage(program))
      .node('mid', ['cut', 'storage'], toMid)
      .node('optimized', ['mid'], (code): Compiled => {
        const { program } = code, ir = program.ir.clone();
        mid.standard.run(ir);
        return { ...code, program: { ...program, ir } };
      })
      .node('wasm', ['optimized'], (code): Uint8Array => wasmBinary({ ...code.program, ir: code.program.ir.clone() }));
    const stages = graph.stages();
    stages.get('source').doc({ summary: 'A SELECT.' });
    stages.get('catalog').doc({ summary: 'Tables with their columns, and slow functions with what a call costs.' });
    stages.get('storage').doc({ summary: 'The tables the query reads, as they lie in memory: columns, and each text once.' });
    stages.get('passes').doc({ summary: 'The passes that move questions behind everything that can make them unnecessary. Replace them to compare.' });
    stages.get('syntax').output('Syntax').doc({ summary: 'Names, literals and calls with their places in the text.' });
    stages.get('plan').output('Plan').doc({ summary: 'Operators over rows. A question stands directly below the first operator that reads its answer.' });
    stages.get('late').output('Plan with fewer calls').doc({ summary: 'After smallest, sort first, ties and seats.' });
    stages.get('rows').output('One row').doc({ summary: 'What happens to one row, with the answer to a question on the spot.' });
    stages.get('cut').output('One row, cut').doc({ summary: 'The same as functions that never wait: each ends where a row has to.' });
    stages.get('mid').output('Mid').doc({ summary: 'Functions, scheduler and memory in the IR that the repository’s back ends share.' });
    stages.get('optimized').output('Mid, optimized').doc({ summary: 'After mid.standard.' });
    stages.get('wasm').output('WebAssembly').doc({ summary: 'A module that exports its memory and `step`.' });
    return graph;
  }
  /** Compiles a query. Nothing runs yet. `change` can give the stages other inputs before, such as other passes. */
  query(sql: string, change?: (stages: Stages) => void): Query { return new Query(this, sql, change); }
  /** Goes on with a saved query, in this process or another one, if tables and functions are the same. */
  resume(saved: Saved, options: RunOptions = {}): Run {
    const query = this.query(saved.sql);
    if (query.stamp !== saved.stamp) throw new Error('this query was saved with other tables or by another version of the compiler');
    return query.start(options, saved);
  }
}

const KINDS: Record<SqlType, (v: Value) => boolean> = {
  integer: v => Number.isSafeInteger(v), real: v => typeof v === 'number' && !Number.isNaN(v), text: v => typeof v === 'string', boolean: v => typeof v === 'boolean',
};
function check(v: Value, type: SqlType, where: () => string): void {
  if (v !== null && !KINDS[type](v)) throw new TypeError(`${where()} should be ${type.toUpperCase()}, not ${typeof v === 'string' ? `the text ${JSON.stringify(v.slice(0, 40))}` : String(v)}`);
}

/** The stages of the compiler for one query. */
export type Stages = ReturnType<Database['compiler']>;

export class Query {
  readonly db: Database;
  readonly sql: string;
  /** every stage of the compiler, for those who want to look */
  readonly stages: Stages;
  readonly code: Compiled;
  private readonly wasm: Uint8Array;
  private module: WebAssembly.Module | null = null;
  constructor(db: Database, sql: string, change?: (stages: Stages) => void) {
    this.db = db;
    this.sql = sql;
    this.stages = db.compiler(sql);
    change?.(this.stages);
    this.code = this.stages.get('optimized');
    this.wasm = this.stages.get('wasm');
  }
  get columns(): readonly string[] { return this.code.names; }
  get storage(): Storage { return this.stages.get('storage'); }
  /** The plan as text, an operator on each line. What stands below is done first. */
  explain(): string { return tree(queryOf(this.stages.get('late'))).map(l => l.text).join('\n'); }
  /** a hash of the program and of all it reads from tables */
  get stamp(): string {
    const { texts, columns } = this.storage, parts = [this.wasm, texts, ...this.code.columns.map(c => { const { data } = columns.get(c)!; return new Uint8Array(data.buffer, data.byteOffset, data.byteLength); })];
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (const bytes of parts) for (let i = 0; i < bytes.length; i++) {
      a = Math.imul(a ^ bytes[i], 0x01000193);
      b = Math.imul(b + bytes[i], 0x5bd1e995) ^ (b >>> 13);
    }
    return [a, b].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  start(options: RunOptions = {}, from?: Saved): Run {
    this.module ??= new WebAssembly.Module(this.wasm as BufferSource);
    return new Run(this, this.module, options, from);
  }
  /** Runs the query to its end and gives all rows. */
  async all(options?: RunOptions): Promise<Row[]> {
    const run = this.start(options);
    if (await run.idle() !== 'finished') throw run.error;
    return run.rows();
  }
}

/** A call or batch that is out. */
interface Flight {
  readonly id: number;
  readonly fn: Declared;
  /** their addresses in the program's memory */
  readonly calls: readonly number[];
  readonly args: readonly (readonly Value[])[];
  readonly abort: AbortController;
}
/** How many rows a program reads before the engine looks at the clock again. */
const FUEL = 20_000;
/** For how long it computes before others get a turn, in milliseconds. */
const SLICE = 8;

export class Run implements AsyncIterable<Row> {
  readonly query: Query;
  readonly memory: Memory;
  state: State = 'running';
  /** why the run is paused or failed, if something went wrong */
  error: unknown = null;
  /** calls made, answers received, calls dropped because nobody needed them any more, answers known from before */
  readonly counts = { calls: 0, answers: 0, dropped: 0, known: 0, work: 0 };
  private readonly observe: NonNullable<RunOptions['observe']>;
  private readonly likely: boolean;
  private readonly waiting = new Map<Declared, number[]>();
  private readonly flights = new Set<Flight>();
  private readonly listeners = new Set<() => void>();
  private computing = false;
  private pausing = false;
  private flown = 0;
  /** where the program was when the calls that wait were last looked through */
  private checked = -1;

  constructor(query: Query, module: WebAssembly.Module, { lookAhead = 0, observe = () => {} }: RunOptions, from?: Saved) {
    this.query = query;
    this.observe = observe;
    this.memory = new Memory(query.code, module, query.storage, from?.memory);
    // twice as many open questions as can be asked at once, so that the next ones are there when answers come
    const atOnce = query.code.slow.map(s => query.db.functionNamed(s.name)).reduce((n, f) => n + f.atOnce * f.batchSize, 0);
    this.memory.set(this.memory.header('window'), Math.max(1, 2 * atOnce));
    this.likely = lookAhead === 'likely';
    this.memory.set(this.memory.header('ahead'), typeof lookAhead === 'number' ? Math.min(1e6, Math.max(0, Math.floor(lookAhead))) : 0);
    queueMicrotask(() => this.compute());
  }

  // ---------------------------------------------------------------- from outside
  /** Stops computing and makes no new calls. Those that are out may come back, unless `now` is set: then they are asked again. */
  pause({ now = false } = {}): void {
    if (this.state !== 'running') return;
    this.pausing = true;
    if (now) for (const f of [...this.flights]) this.land(f, () => { for (const c of f.calls) this.queue(f.fn).push(c); }, 'dropped');
    this.settle();
  }
  /** Goes on after a pause, and asks again where a call failed. */
  resume(): void {
    if (this.state !== 'paused' && !this.pausing) return;
    this.pausing = false;
    this.error = null;
    if (this.state === 'paused') this.become('running');
    this.compute();
  }
  /** The query as it is now. Calls that are out are asked again when it goes on. */
  save(): Saved {
    if (this.state === 'failed') throw new Error('a failed query cannot be saved');
    return { sql: this.query.sql, stamp: this.query.stamp, memory: this.memory.save() };
  }
  /** Resolves as soon as nothing goes on any more: finished, paused with no call out, or failed. */
  async idle(): Promise<State> {
    while (this.state === 'running') await this.change();
    return this.state;
  }
  /** All rows that are complete, in the order of the result. */
  rows(): Row[] { return this.memory.rows().map(this.named); }
  /** The rows one after the other, each as soon as it and all before it are complete. */
  async *[Symbol.asyncIterator](): AsyncGenerator<Row, void, undefined> {
    for (const cursor = this.memory.cursor(); ; ) {
      const row = cursor.next();
      if (row) { yield this.named(row); continue; }
      if (this.state === 'finished') return;
      if (this.state !== 'running') throw this.error ?? new Error('the query is paused');
      await this.change();
    }
  }
  /** What each row of the current loop is doing. */
  lines(): Line[] { return this.memory.lines(); }
  /** How many bytes the query would take if it were saved now. */
  get size(): number { return this.memory.get(this.memory.header('heap')) - this.query.code.placement.header; }
  private named = (row: readonly Value[]): Row => Object.fromEntries(this.query.columns.map((c, i) => [c, row[i]]));
  private change(): Promise<void> { return new Promise(resolve => { this.listeners.add(resolve); }); }

  // ---------------------------------------------------------------- work
  private become(state: State): void {
    this.state = state;
    try { this.observe({ kind: 'state', at: performance.now(), state }); } finally { this.changed(); }
  }
  private changed(): void {
    const all = [...this.listeners];
    this.listeners.clear();
    for (const f of all) f();
  }
  private fail(error: unknown): void {
    this.error = error;
    for (const f of [...this.flights]) this.land(f, () => {}, 'dropped');
    this.become('failed');
  }
  /** Lets the program run as far as it gets, makes the calls it wants, and comes back when an answer is there. */
  private compute(): void {
    if (this.state !== 'running' || this.computing || this.pausing) return;
    this.computing = true;
    const start = performance.now();
    try {
      for (;;) {
        if (this.likely) this.guess();
        const status = this.memory.run.step(FUEL);
        if (status === FINISHED) {
          this.worked(start);
          for (const f of [...this.flights]) this.land(f, () => {}, 'dropped');
          this.computing = false;
          return this.become('finished');
        }
        if (status === WAITING && !this.serve()) break;
        if (performance.now() - start < SLICE) continue;
        this.worked(start);
        setTimeout(() => {
          this.computing = false;
          this.compute();
          this.settle();
        }, 0);
        return this.changed();
      }
      this.worked(start);
      this.computing = false;
      if (this.launch()) queueMicrotask(() => this.compute());
      else if (!this.flights.size) throw new Error('the scheduler is stuck: rows wait, and no call is out');
      this.changed();
    } catch (e) {
      this.computing = false;
      const why = this.memory.get(this.memory.header('error'));
      this.fail(why ? new RangeError(ERRORS[why]) : e);
    }
  }
  /**
   * Takes the calls that the program wants to have made. Says whether it can go on at once, because some of all its
   * calls are answered already, or because nobody wants them any more, as after a loop that looked ahead.
   */
  private serve(): boolean {
    const { memory } = this, { run } = memory, word = (name: 'unanswered' | 'step' | 'full') => memory.get(memory.header(name)), before = word('unanswered');
    for (let c; (c = run.next_call()); ) if (!this.isKnown(c)) this.queue(this.functionOf(c)).push(c);
    // a row that asks is given up only when a limit is full or a loop is over
    const at = 2 * word('step') + word('full');
    if (at !== this.checked) {
      this.checked = at;
      for (const [f, q] of this.waiting) this.waiting.set(f, q.filter(c => this.isWanted(c)));
    }
    for (const f of [...this.flights]) if (!f.calls.some(c => run.wanted(c))) this.land(f, () => { for (const c of f.calls) run.forget(c); }, 'dropped');
    return word('unanswered') < before;
  }
  /** Answers a call that was answered before, for this query or another one. */
  private isKnown(c: number): boolean {
    const { fn, args } = this.memory.call(c), known = this.query.db.answers.get(fn + keyText(args));
    if (known === undefined) return false;
    this.memory.answer(c, known);
    this.counts.known++;
    this.observe({ kind: 'known', at: performance.now(), fn, args });
    return true;
  }
  /** Whether a call that waits to be made still has to be. */
  private isWanted(c: number): boolean {
    if (this.memory.run.wanted(c)) return true;
    this.memory.run.forget(c);
    return false;
  }
  /**
   * If one row in three has passed so far, five seats need about fifteen rows. Before anything is known, a function's
   * `holds` counts like four rows.
   */
  private guess(): void {
    const { memory } = this, limit = this.query.code.limits.get(memory.get(memory.header('step')));
    if (!limit) return;
    const [first] = this.query.code.slow, taken = memory.get(limit.seat), free = limit.count - taken;
    const rate = (taken + 4 * this.query.db.functionNamed(first.name).holds) / (taken + memory.get(memory.header('out')) + 4);
    memory.set(memory.header('ahead'), Math.max(0, Math.min(1e6, Math.ceil(free / Math.max(rate, 0.01)) - free)));
  }
  private worked(start: number): void {
    const at = performance.now();
    this.counts.work += at - start;
    this.observe({ kind: 'work', at: start, ms: at - start });
  }
  private functionOf = (call: number): Declared => this.query.db.functionNamed(this.memory.call(call).fn);
  private queue(f: Declared): number[] {
    let q = this.waiting.get(f);
    if (!q) this.waiting.set(f, (q = []));
    return q;
  }
  /** Makes as many calls as may be out. Says whether it met some that need not be made any more. */
  private launch(): boolean {
    let fewer = false;
    for (const [fn, q] of this.waiting) for (let out = [...this.flights].filter(f => f.fn === fn).length; q.length && out < fn.atOnce; ) {
      const calls: number[] = [];
      let i = 0;
      while (i < q.length && calls.length < fn.batchSize) {
        const c = q[i++];
        if (this.isWanted(c) && !this.isKnown(c)) calls.push(c);
        else fewer = true;
      }
      q.splice(0, i);
      if (!calls.length) continue;
      this.fly({ id: ++this.flown, fn, calls, args: calls.map(c => this.memory.call(c).args), abort: new AbortController() });
      out++;
    }
    return fewer;
  }
  private fly(f: Flight): void {
    this.flights.add(f);
    this.counts.calls += f.calls.length;
    this.observe({ kind: 'call', at: performance.now(), id: f.id, fn: f.fn.name, calls: f.args });
    const { batch, call } = f.fn, about: Call = { signal: f.abort.signal };
    const answers = async () => {
      const values = batch ? await batch(f.args, about) : [await call!(...f.args[0], about)];
      if (values.length !== f.calls.length) throw new TypeError(`${f.fn.name} gave ${values.length} answers to ${f.calls.length} calls`);
      return values.map(v => { check(v ?? null, f.fn.returns, () => `the answer of ${f.fn.name}`); return v ?? null; });
    };
    // nobody waits any more for the answer of a call that was dropped, and its failure does not matter either
    answers().then(values => { if (this.flights.has(f)) this.landed(f, values); }, reason => {
      if (!this.flights.has(f)) return;
      this.error = reason;
      this.pausing = true;
      this.land(f, () => { this.queue(f.fn).unshift(...f.calls); }, 'failed', reason);
      this.settle();
    });
  }
  private landed(f: Flight, values: readonly Value[]): void {
    this.flights.delete(f);
    this.counts.answers += values.length;
    try {
      this.observe({ kind: 'answer', at: performance.now(), id: f.id, values });
      values.forEach((v, i) => {
        this.query.db.answers.set(f.fn.name + keyText(f.args[i]), v);
        this.memory.answer(f.calls[i], v);
      });
    } catch (e) { return this.fail(e); }
    this.compute();
    this.settle();
  }
  private land(f: Flight, then: () => void, kind: 'dropped' | 'failed', reason?: unknown): void {
    this.flights.delete(f);
    f.abort.abort();
    then();
    if (kind === 'dropped') this.counts.dropped += f.calls.length;
    this.observe({ kind, at: performance.now(), id: f.id, reason });
  }
  /** Paused is what a run is when it should pause and no call is out any more. */
  private settle(): void {
    if (this.state === 'running' && this.pausing && !this.flights.size && !this.computing) this.become('paused');
  }
}
