import { Editor } from './batch.ts';
import type { Batch } from './batch.ts';
import type { Row } from './parser.ts';
import type { Program } from './plan.ts';
import { Relation, difference, tupleKey } from './relation.ts';
import { evaluate, relationOf } from './execute.ts';
import type { ComponentWork, Frontier } from './execute.ts';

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

  constructor(program: Program) {
    this.#program = program;
    this.#editor = new Editor(program.bound.predicates);
    this.#tables = program.bound.predicates.map(() => new Relation());
    for (const { predicate, row } of program.bound.facts) this.#tables[predicate.id].add(row);
    this.#report = this.#materialize(0);
  }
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
      const { predicates, dependencies, negated } = schedule.component;
      // Rows that are gone take matches away, and so do new ones that a rule negates.
      const rebuild = dependencies.some(p => removed.has(p.id)) || negated.some(p => added.has(p.id));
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
