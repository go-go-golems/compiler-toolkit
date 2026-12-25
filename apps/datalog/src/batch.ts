import { copyValue } from './parser.ts';
import type { Row, Value } from './parser.ts';
import type { Predicate } from './resolve.ts';

/** The edits of one batch, for either database. If it has several for one fact, the last one counts. */
export interface Batch {
  insert(name: string, ...row: Value[]): this;
  remove(name: string, ...row: Value[]): this;
  use(edit: (batch: this) => void): this;
}

/** Checks the edits of a batch and hands them on. Nothing else happens before the callback has returned. */
export class Editor {
  readonly #names: ReadonlyMap<string, Predicate>;
  #editing = false;

  constructor(predicates: readonly Predicate[]) {
    this.#names = new Map(predicates.map(p => [p.name, p]));
  }
  lookup(name: string): Predicate {
    const predicate = this.#names.get(name);
    if (!predicate) throw Error('unknown predicate ' + name);
    return predicate;
  }
  run(edit: (batch: Batch) => void, write: (predicate: Predicate, row: Row, present: boolean) => void): void {
    if (this.#editing) throw Error('nested update');
    let active = true;
    const record = (present: boolean, name: string, values: Value[]) => {
      if (!active) throw Error('batch already closed');
      const predicate = this.lookup(name);
      if (!predicate.input) throw Error('cannot update derived predicate ' + name);
      if (values.length !== predicate.arity) throw Error('inconsistent arity for ' + name);
      write(predicate, Object.freeze(values.map(copyValue)), present);
    };
    const batch: Batch = {
      insert(name, ...values) { record(true, name, values); return this; },
      remove(name, ...values) { record(false, name, values); return this; },
      use(fragment) { fragment(this); return this; },
    };
    this.#editing = true;
    try { edit(batch); }
    finally { active = false; this.#editing = false; }
  }
}
