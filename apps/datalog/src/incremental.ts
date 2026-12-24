import { Editor } from './batch.ts';
import type { Batch } from './batch.ts';
import type { Row } from './parser.ts';
import type { Component } from './components.ts';
import type { Program, Schedule } from './plan.ts';
import { Relation, difference, tupleKey } from './relation.ts';
import { Tally, evaluate, relationOf } from './execute.ts';
import type { Back, Change, ComponentWork, Frontier, Mode, Past, Repair } from './execute.ts';
import { ROW, rank, retract } from './repair.ts';

export interface Snapshot {
  readonly name: string;
  readonly size: number;
  rows(): readonly Row[];
}
export interface Changes {
  readonly added: readonly Row[];
  readonly removed: readonly Row[];
}
export interface Report {
  readonly version: number;
  readonly components: readonly ComponentWork[];
  readonly peakLiveRows: number;
  readonly rows: number;
}

export interface Options {
  /**
   * When a group of relations loses rows, they are taken out one by one, unless that costs more than this share of
   * computing the group again. This changes only the time, never a result. 0: always compute it again. Infinity: never.
   * By default 0.6: about where giving up has cost as much as computing it again.
   */
  readonly repair?: number;
}

type Edits = Map<number, Map<string, { present: boolean; row: Row }>>;

/** Before the first row. Heights are only made for a repair: most of the time, the order of the rows in the tables is enough. */
function begin({ predicates, recursive, repairable }: Component): Past {
  const order = !recursive || !repairable ? undefined : predicates.length === 1 ? 'rows' : predicates.some(p => p.aggregate) ? undefined : [];
  return { matches: 0, top: 0, order, ...predicates[0].aggregate === 'sum' && { sums: new Map() } };
}
const empty = new Relation();
const total = (frontier: Frontier) => [...frontier.values()].reduce((sum, rows) => sum + rows.size, 0);

export class Database {
  readonly #program: Program;
  readonly #tables: Relation[];
  readonly #editor: Editor;
  #inserted: Frontier = new Map();
  #removed: Frontier = new Map();
  #report: Report;
  readonly #repair: number;
  /** for each group of the program */
  readonly #past: Past[];

  constructor(program: Program, { repair = .6 }: Options = {}) {
    this.#program = program;
    this.#repair = repair;
    this.#past = program.plans.map(({ component }) => begin(component));
    this.#editor = new Editor(program.bound.predicates);
    this.#tables = program.bound.predicates.map(p => new Relation(p.aggregate));
    for (const { predicate, row } of program.bound.facts) this.#tables[predicate.id].add(row);
    this.#report = this.#materialize(0);
  }
  /** What each group of `program.plans` keeps for its next repair. For tests. */
  get past(): readonly Past[] { return this.#past; }
  get report() { return this.#report; }
  relation(name: string): Snapshot {
    const rows = Object.freeze([...this.#tables[this.#editor.lookup(name).id].rows()]);
    return Object.freeze({ name, size: rows.length, rows: () => rows });
  }
  changes(name: string): Changes {
    const id = this.#editor.lookup(name).id;
    return Object.freeze({
      added: Object.freeze([...(this.#inserted.get(id)?.rows() ?? [])]),
      removed: Object.freeze([...(this.#removed.get(id)?.rows() ?? [])]),
    });
  }

  // Record the last edit for each input tuple. During the synchronous
  // callback, queries still observe the preceding completed version.
  apply(edit: (batch: Batch) => void): this {
    const edits: Edits = new Map();
    this.#editor.run(edit, ({ id }, row, present) => {
      let writes = edits.get(id);
      if (!writes) edits.set(id, writes = new Map());
      writes.set(tupleKey(row), { present, row });
    });
    const undo: (() => void)[] = [];
    try { this.#report = this.#materialize(this.#report.version + 1, edits, undo); }
    catch (error) {
      while (undo.length) undo.pop()!();
      throw error;
    }
    return this;
  }

  // A rule can fail, for example when it adds up a symbol. `undo` gets the steps that bring back the last version.
  #materialize(version: number, edits?: Edits, undo: (() => void)[] = []): Report {
    const { plans, consumers } = this.#program;
    const tables = this.#tables;
    const added: Frontier = new Map(), removed: Frontier = new Map();
    const pending = new Set<number>();
    const changes = (id: number) => {
      for (const target of consumers[id]) pending.add(target);
    };
    const restore = (plus: Frontier, minus: Frontier) => undo.push(() => {
      for (const [id, rows] of plus) for (const row of rows.rows()) tables[id].remove(row);
      for (const [id, rows] of minus) for (const row of rows.rows()) tables[id].add(row);
    });
    let count = tables.reduce((sum, table) => sum + table.size, 0);
    let peak = count;
    if (edits) {
      for (const [id, writes] of edits) for (const { present, row } of writes.values()) {
        if (tables[id].has(row) === present) continue;
        if (present) {
          tables[id].add(row);
          relationOf(added, id).add(row);
          peak = Math.max(peak, ++count);
        } else {
          tables[id].remove(row);
          relationOf(removed, id).add(row);
          count--;
        }
        changes(id);
      }
      restore(new Map(added), new Map(removed));
    } else {
      tables.forEach((rows, id) => { if (rows.size) added.set(id, rows); });
    }

    const components: ComponentWork[] = [], leave: (() => void)[] = [];
    for (const [i, schedule] of plans.entries()) {
      if (edits && !pending.has(i)) continue;
      const { component, component: { predicates, negated, read } } = schedule;
      const found: Frontier = new Map(), lost: Frontier = new Map(), prior = new Map<number, Relation>();
      const size = predicates.reduce((sum, { id }) => sum + tables[id].size, 0);
      let past = this.#past[i], mode: Mode = edits ? 'insert' : 'initial', back: Back | undefined, repair: Repair | undefined;
      let tally = past.sums && new Tally();
      // Rows that are gone take matches away, and so do new ones that a rule negates.
      if (edits && (read.some(p => removed.has(p.id)) || negated.some(p => added.has(p.id)))) {
        const tried = this.#retract(schedule, past, { added, removed }, size, tally);
        repair = tried?.repair;
        mode = tried?.gone ? 'repair' : 'rebuild';
        back = tried?.back;
        for (const { id, row, key } of tried?.gone ?? []) { tables[id].remove(row, key); relationOf(lost, id).add(row); }
      }
      if (mode === 'rebuild') {
        // Clear every member of the affected SCC together. Keeping even one
        // stale relation could supply a seed for a cycle with no external proof.
        for (const { id, aggregate } of predicates) {
          const table = tables[id];
          prior.set(id, table);
          undo.push(() => { tables[id] = table; });
          tables[id] = new Relation(aggregate);
        }
        past = begin(component);
        if (tally) tally = new Tally();
        if (component.recursive && component.repairable && !past.order) past.heights = new Map();
      } else {
        restore(found, lost);
        past = { ...past };
      }
      const was = this.#past[i], rounds = was.order?.length ?? 0;
      this.#past[i] = past;
      undo.push(() => {
        this.#past[i] = was;
        if (Array.isArray(was.order)) was.order.length = rounds;
        // A row that a better one had replaced comes back behind the rows that it gave.
        else if (mode === 'insert' && total(lost)) was.order = undefined;
        if (mode !== 'rebuild') for (const rows of found.values()) for (const row of rows.rows()) was.heights?.delete(row);
      });
      const work = evaluate(schedule, tables, mode, { added, removed }, found, lost, past, back, tally);
      if (tally) { const { sums } = past, done = tally; undo.push(() => done.count(sums!, -1)); }
      past.matches += work.attempts - (mode === 'repair' ? repair!.matches : 0);
      components.push(repair ? Object.freeze({ ...work, repair }) : work);
      // Only at the end of a batch: until then the rows can come back.
      if (past.heights) leave.push(() => { for (const rows of lost.values()) for (const row of rows.rows()) past.heights!.delete(row); });
      count += total(found) - total(lost);
      peak = Math.max(peak, count);
      if (mode === 'rebuild') count -= size;
      for (const { id } of predicates) {
        const old = prior.get(id);
        // A row that a repair took out and put back has not changed.
        const plus = old ? difference(tables[id], old) : mode === 'repair' ? difference(found.get(id) ?? empty, lost.get(id) ?? empty) : found.get(id);
        const minus = old ? difference(old, tables[id]) : mode === 'repair' ? difference(lost.get(id) ?? empty, tables[id]) : lost.get(id);
        if (plus?.size) added.set(id, plus);
        if (minus?.size) removed.set(id, minus);
        if (added.has(id) || removed.has(id)) changes(id);
      }
    }
    for (const step of leave) step();
    this.#inserted = added;
    this.#removed = removed;
    return Object.freeze({ version, components: Object.freeze(components), peakLiveRows: peak, rows: count });
  }

  /** Which rows of a group of `size` rows have to go? Undefined if it cannot be repaired. Without `gone`, that would cost too much. */
  #retract(schedule: Schedule, past: Past, change: Change, size: number, tally?: Tally) {
    const { read, recursive, repairable } = schedule.component;
    if (!repairable || !this.#repair || recursive && !past.heights && !past.order) return undefined;
    // To compute the group again, its inputs are read, each match is found, and each row is stored.
    const again = read.reduce((sum, { id }) => sum + this.#tables[id].size, past.matches + ROW * size);
    // The heights belong to the version before the batch. So they stay if the batch fails.
    const ranks = () => {
      if (recursive && !past.heights) Object.assign(past, rank(schedule, this.#tables, past.order!), { order: undefined });
      return past.heights;
    };
    const { gone, back, ...work } = retract(schedule, this.#tables, change, ranks, again * this.#repair, tally);
    return { gone, back, repair: Object.freeze({ ...work, out: gone?.length ?? 0, back: back?.length ?? 0 }) };
  }
}
