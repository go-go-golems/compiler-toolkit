import { copyValue } from './parser.ts';
import type { Row, Value } from './parser.ts';
import type { Predicate } from './resolve.ts';
import type { Program } from './plan.ts';
import { Relation, difference, tupleKey } from './relation.ts';
import { evaluate, relationOf } from './execute.ts';
import type { ComponentWork, Frontier } from './execute.ts';

export interface Batch {
  insert(name: string, ...row: Value[]): this;
  remove(name: string, ...row: Value[]): this;
  use(edit: (batch: Batch) => void): this;
}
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
  readonly #names = new Map<string, Predicate>();
  #inserted: Frontier = new Map();
  #removed: Frontier = new Map();
  #report: Report;
  #editing = false;

  constructor(program: Program) {
    this.#program = program;
    this.#tables = program.bound.predicates.map(predicate => {
      this.#names.set(predicate.name, predicate);
      return new Relation();
    });
    for (const { predicate, row } of program.bound.facts) this.#tables[predicate.id].add(row);
    this.#report = this.#materialize(0);
  }
  #lookup(name: string): Predicate {
    const predicate = this.#names.get(name);
    if (!predicate) throw Error('unknown predicate ' + name);
    return predicate;
  }
  get report() { return this.#report; }
  relation(name: string): Snapshot {
    const rows = Object.freeze([...this.#tables[this.#lookup(name).id].rows()]);
    return Object.freeze({ name, size: rows.length, rows: () => rows });
  }
  changes(name: string): Changes {
    const id = this.#lookup(name).id;
    return Object.freeze({
      added: Object.freeze([...(this.#inserted.get(id)?.rows() ?? [])]),
      removed: Object.freeze([...(this.#removed.get(id)?.rows() ?? [])]),
    });
  }

  // Record the last edit for each input tuple. During the synchronous
  // callback, queries still observe the preceding completed version.
  apply(edit: (batch: Batch) => void): this {
    if (this.#editing) throw Error('nested update');
    const edits: Edits = new Map();
    let active = true;
    const record = (present: boolean, name: string, values: Value[]) => {
      if (!active) throw Error('batch already closed');
      const { id, input, arity } = this.#lookup(name);
      if (!input) throw Error('cannot update derived predicate ' + name);
      if (values.length !== arity) throw Error('inconsistent arity for ' + name);
      const row = Object.freeze(values.map(copyValue));
      let writes = edits.get(id);
      if (!writes) edits.set(id, writes = new Map());
      writes.set(tupleKey(row), { present, row });
    };
    const batch: Batch = {
      insert(name, ...values) { record(true, name, values); return this; },
      remove(name, ...values) { record(false, name, values); return this; },
      use(fragment) { fragment(this); return this; },
    };
    this.#editing = true;
    try { edit(batch); }
    finally { active = false; this.#editing = false; }
    this.#report = this.#materialize(this.#report.version + 1, edits);
    return this;
  }

  #materialize(version: number, edits?: Edits): Report {
    const { plans, consumers } = this.#program;
    const tables = this.#tables;
    const added: Frontier = new Map(), removed: Frontier = new Map();
    const pending = new Set<number>();
    const changes = (id: number) => {
      for (const target of consumers[id]) pending.add(target);
    };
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
    } else {
      tables.forEach((rows, id) => { if (rows.size) added.set(id, rows); });
    }

    const components: ComponentWork[] = [];
    for (const [i, schedule] of plans.entries()) {
      if (edits && !pending.has(i)) continue;
      const { predicates, dependencies } = schedule.component;
      const rebuild = dependencies.some(p => removed.has(p.id));
      // Clear every member of the affected SCC together. Keeping even one
      // stale relation could supply a seed for a cycle with no external proof.
      const prior = new Map<number, Relation>();
      if (rebuild) for (const { id } of predicates) {
        prior.set(id, tables[id]);
        tables[id] = new Relation();
      }
      const result = evaluate(schedule, tables, !edits ? 'initial' : rebuild ? 'rebuild' : 'insert', added);
      components.push(result.stats);
      count += result.stats.novel;
      peak = Math.max(peak, count);
      for (const { id } of predicates) {
        const old = prior.get(id);
        const plus = old ? difference(tables[id], old) : result.added.get(id);
        if (plus?.size) added.set(id, plus);
        if (old) {
          count -= old.size;
          const minus = difference(old, tables[id]);
          if (minus.size) removed.set(id, minus);
        }
        if (added.has(id) || removed.has(id)) changes(id);
      }
    }
    this.#inserted = added;
    this.#removed = removed;
    return Object.freeze({ version, components: Object.freeze(components), peakLiveRows: peak, rows: count });
  }
}
