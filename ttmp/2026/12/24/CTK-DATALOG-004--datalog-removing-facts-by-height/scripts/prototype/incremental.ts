import { Editor } from './batch.ts';
import type { Batch } from './batch.ts';
import type { Row } from './parser.ts';
import type { Program } from './plan.ts';
import { Relation, difference, tupleKey } from './relation.ts';
import { evaluate, relationOf, tune } from './execute.ts';
import type { Back, ComponentWork, Frontier, Mode, Past } from './execute.ts';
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

type Edits = Map<number, Map<string, { present: boolean; row: Row }>>;

export class Database {
  readonly #program: Program;
  readonly #tables: Relation[];
  readonly #editor: Editor;
  #inserted: Frontier = new Map();
  #removed: Frontier = new Map();
  #report: Report;
  readonly #past: Past[];
  /** A repair may cost this share of what computing the group again would cost. */
  readonly #share: number;

  constructor(program: Program, { repair = .4 }: { repair?: number } = {}) {
    this.#program = program;
    this.#share = repair;
    this.#past = program.plans.map(() => ({ matches: 0, top: 0 }));
    this.#editor = new Editor(program.bound.predicates);
    this.#tables = program.bound.predicates.map(p => new Relation(p.best));
    for (const { predicate, row } of program.bound.facts) this.#tables[predicate.id].add(row);
    this.#report = this.#materialize(0);
  }
  /** for the experiments */
  get past() { return this.#past; }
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
      const { predicates, dependencies, negated, rules, recursive, repairable } = schedule.component;
      let was = this.#past[i];
      const before = predicates.reduce((n, p) => n + tables[p.id].size, 0);
      const read = new Set(rules.flatMap(r => r.body.filter(a => !a.negated).map(a => a.predicate)));
      // Rows that are gone take matches away, and so do new ones that a rule negates.
      const loses = !!edits && (dependencies.some(p => removed.has(p.id) && read.has(p)) || negated.some(p => added.has(p.id)));
      const orderly = predicates.every(p => !p.best) && (predicates.length > 1 || tune.first === 'rounds');
      let past: Past = { ...was }, mode: Mode = !edits ? 'initial' : loses ? 'rebuild' : 'insert', back: Back = [];
      let tried: { followed?: number; searches?: number; searched?: number; limit?: number; out?: number; back?: number } = {};
      const found: Frontier = new Map(), lost: Frontier = new Map();
      if (loses && repairable && this.#share > 0) {
        // The heights belong to the version before the batch. So they stay if the batch fails.
        const ranks = () => {
          if (recursive && !past.heights) { Object.assign(past, rank(schedule, tables, past)); this.#past[i] = was = { ...past }; }
          return past.heights;
        };
        if (!recursive || past.heights || past.order || predicates.length === 1 && !past.broken) {
          const { matches, searches, gone, back: again, work } = retract(schedule, tables, { added, removed }, ranks, (was.matches + ROW * before) * this.#share);
          tried = { followed: matches, searches, searched: work.visited, limit: (was.matches + ROW * before) * this.#share, out: gone?.length, back: again?.length };
          if (gone) {
            mode = 'repair';
            back = again;
            restore(found, lost);
            for (const { id, row, key } of gone) { tables[id].remove(row, key); relationOf(lost, id).add(row); }
            past.matches -= matches;
          }
        }
      }
      // Clear every member of the affected SCC together. Keeping even one
      // stale relation could supply a seed for a cycle with no external proof.
      const prior = new Map<number, Relation>();
      if (mode === 'rebuild') for (const { id } of predicates) {
        const table = tables[id];
        prior.set(id, table);
        undo.push(() => { tables[id] = table; });
        tables[id] = new Relation(table.best);
      }
      if (mode === 'rebuild' || mode === 'initial') {
        past = { matches: 0, top: 0, ...recursive && repairable && (tune.eager || mode === 'rebuild' && predicates.length > 1 && !orderly) ? { heights: new Map() } : orderly && recursive && repairable ? { order: [] } : {} };
      }
      const size = past.order?.length ?? 0;
      undo.push(() => {
        if (past.order) past.order.length = size;
        // A row that a better one had replaced comes back behind the rows that it gave. So the order says nothing any more.
        this.#past[i] = !was.heights && mode === 'insert' && [...lost.values()].some(r => r.size) ? { ...was, order: undefined, broken: true } : was;
        if (past.heights) for (const rows of found.values()) for (const row of rows.rows()) past.heights.delete(row);
      });
      if (mode === 'insert') restore(found, lost);
      // Only when the batch has succeeded: until then the rows can come back.
      leave.push(() => { for (const rows of lost.values()) for (const row of rows.rows()) past.heights?.delete(row); });
      const dropped = negated.some(p => removed.has(p.id)) ? removed : undefined;
      const { rounds, ...work } = evaluate(schedule, tables, mode, added, found, lost, recursive ? past : undefined, mode === 'insert' || mode === 'repair' ? dropped : undefined, back);
      past.matches += work.attempts;
      this.#past[i] = past;
      components.push(Object.freeze({ ...work, mode, rounds, ...tried, predicates: Object.freeze(predicates.map(p => p.name)) }));
      const now = predicates.reduce((n, p) => n + tables[p.id].size, 0);
      peak = Math.max(peak, count + now - (mode === 'rebuild' ? 0 : before));
      count += now - before;
      for (const { id } of predicates) {
        const old = prior.get(id);
        const plus = old ? difference(tables[id], old) : mode === 'repair' ? difference(found.get(id) ?? new Relation(), lost.get(id) ?? new Relation()) : found.get(id);
        const minus = old ? difference(old, tables[id]) : mode === 'repair' ? difference(lost.get(id) ?? new Relation(), tables[id]) : lost.get(id);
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
}
