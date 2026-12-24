import type { Aggregate, Row, Value } from './parser.ts';
import type { BoundAtom, Operand } from './resolve.ts';
import { noInteger } from './resolve.ts';
import type { Plan, Schedule } from './plan.ts';
import { PATIENCE, endless, originsOf } from './origins.ts';
import type { Origin } from './origins.ts';
import { Relation } from './relation.ts';

export type Frontier = Map<number, Relation>;
export function emptyWork() {
  return { scans: 0, probes: 0, indexBuilds: 0, visited: 0, attempts: 0, novel: 0 };
}
export type Work = ReturnType<typeof emptyWork>;

export function relationOf(frontier: Frontier, id: number, aggregate?: Aggregate): Relation {
  let relation = frontier.get(id);
  if (!relation) frontier.set(id, relation = new Relation(aggregate));
  return relation;
}

export function equal(left: Value, right: Value) {
  return left === right || (typeof left === 'object' && typeof right === 'object' && left.text === right.text);
}

/** The new and the lost rows of the relations that have changed so far in a batch. */
export interface Change { readonly added: Frontier; readonly removed: Frontier }
/** Rows that a repair has taken out and that have another match, with their keys. */
export type Back = readonly { readonly id: number; readonly row: Row; readonly key: string }[];

/** What a group remembers between batches, for a repair. */
export interface Past {
  /** how many matches give its rows */
  matches: number;
  /**
   * How the tables tell in which order the rows came. `rows`: the group has one relation, so it is the order of the rows.
   * Otherwise the sizes of all relations after each round. Undefined: they do not tell.
   */
  order?: 'rows' | number[][];
  /** For a relation of sums: how many matches each key has. */
  sums?: Map<string, number>;
  /** From the first repair on: a number for each row. Some match gives it from rows with smaller numbers. */
  heights?: Map<Row, number>;
  /** the highest one */
  top: number;
}

/** What the matches that a batch gains and loses add to a relation of sums. */
export class Tally {
  readonly #keys = new Map<string, { readonly row: Row; matches: number; sum: bigint }>();
  /** One more match that gives this row, or one less. */
  add(row: Row, key: string, by: 1 | -1): void {
    const value = row[row.length - 1] as bigint, so = this.#keys.get(key), sum = by === 1 ? value : -value;
    if (so) { so.matches += by; so.sum += sum; } else this.#keys.set(key, { row, matches: by, sum });
  }
  entries() { return this.#keys.entries(); }
  /** Adds the numbers of matches to those of the version before, or takes them away again. */
  count(sums: Map<string, number>, by: 1 | -1): void {
    for (const [key, { matches }] of this.#keys) { const n = (sums.get(key) ?? 0) + by * matches; if (n) sums.set(key, n); else sums.delete(key); }
  }
}

// A slot has a unique first writer in this plan. After backtracking, another
// candidate overwrites every newly bound slot before any downstream read.
// Goals in front of a pivot from another group read the version before the batch. `dropped` has what a negated relation has lost since.
function join(plan: Plan, current: Relation[], delta: Frontier, next: Frontier, work: Work, dropped?: Frontier, origins?: Map<Row, Origin>, tally?: Tally) {
  const slots: Value[] = [];
  const read = (op: Operand) => typeof op === 'number' ? slots[op] : op;
  const { head: { predicate, args }, sum } = plan.rule, { id: target, aggregate } = predicate;
  const wasThere = (a: BoundAtom, row: Row) => !!dropped && !!plan.pivot && a.occurrence < plan.pivot.occurrence && !!dropped.get(a.predicate.id)?.has(row);
  const free = (absent: readonly BoundAtom[]) => absent.every(a => { const row = a.args.map(read); return !current[a.predicate.id].has(row) && !wasThere(a, row); });
  // A row of a delta is the same object as in its table. So a set of objects finds it, and no text key is built per candidate.
  const recent = new Map<number, ReadonlySet<Row>>();
  for (const { atom, view } of plan.steps) if (view === 'old') recent.set(atom.predicate.id, new Set(delta.get(atom.predicate.id)?.rows()));
  const passed: Row[] = [];                                           // for each goal of plan.passes, its row
  function visit(pc: number) {
    if (pc === plan.steps.length) {
      work.attempts++;
      if (sum) slots[sum.slot] = sum.of.reduce((total: bigint, x) => {
        const value = read(x);
        if (typeof value !== 'bigint') throw noInteger(predicate, value);
        return total + value;
      }, 0n);
      const row = args.map(read), found = current[target].keyOf(row);
      if (tally) return tally.add(row, found, 1);
      if (current[target].covers(row, found) || !relationOf(next, target, aggregate).add(row, found)) return;
      work.novel++;
      // The pivot is a new row. If its value is not in the sum, another new row may pass its value on. Old rows alone do
      // so only when a key or a plain row is new, and that ends.
      if (origins && aggregate) origins.set(row, { predicate, row, from: origins.get(passed.find((r, k) => plan.passes[k] === plan.pivot || delta.get(plan.passes[k].predicate.id)?.has(r))!) });
      return;
    }
    const { atom, view, key, writes, absent } = plan.steps[pc], passing = origins ? plan.passes.indexOf(atom) : -1;
    const id = atom.predicate.id;
    const source = view === 'delta' ? (atom.negated ? dropped! : delta).get(id)! : current[id];
    const except = view === 'old' ? recent.get(id) : undefined;
    if (key.length) work.probes++;
    else work.scans++;
    const candidates = key.length
      ? source.probe(key, key.map(i => read(atom.args[i])), work)
      : source.rows();
    rows: for (const row of candidates) {
      work.visited++;
      if (except?.has(row)) continue;
      for (let i = 0; i < row.length; i++) {
        const op = atom.args[i];
        if (writes[i] && typeof op === 'number') slots[op] = row[i];
        else if (!equal(read(op), row[i])) continue rows;
      }
      if (passing >= 0) passed[passing] = row;
      if (!absent.length || free(absent)) visit(pc + 1);
    }
  }
  if (free(plan.absent)) visit(0);
}

export type Mode = 'initial' | 'insert' | 'repair' | 'rebuild';
export interface ComponentWork extends Work {
  readonly predicates: readonly string[];
  readonly mode: Mode;
  readonly rounds: number;
  /** What was done to take rows out. In a group with the mode `rebuild`, it was given up. */
  readonly repair?: Repair;
}
export interface Repair {
  /** matches that are gone */
  readonly matches: number;
  /** searches for another match of a row, also those that were left when it was given up, and the rows read for that and for the matches that are gone */
  readonly searches: number;
  readonly searched: number;
  /** rows taken out, and those of them that came back from other matches */
  readonly out: number;
  readonly back: number;
}

// Tables contain the completed prior round. Only next is writable while one
// round runs. An old view is current minus that predicate's delta. A rule can fail in any round. So `added` and `lost`
// belong to the caller, who can then take back what has been done.
// `past` keeps what a repair will need. `back` are more rows for the first round, and `tally` has the matches that a relation of sums has lost.
export function evaluate(schedule: Schedule, tables: Relation[], mode: Mode, change: Change, added: Frontier, lost: Frontier, past: Past, back: Back = [], tally?: Tally): ComponentWork {
  const work = emptyWork(), { improves, recursive, predicates, negated } = schedule.component, log = Array.isArray(past.order) ? past.order : undefined;
  let origins: Map<Row, Origin> | undefined, patience = PATIENCE;
  let delta = change.added, rounds = 0;
  let phase: Plan['phase'] = mode === 'insert' || mode === 'repair' ? 'insert' : 'seed';
  const dropped = phase === 'insert' && negated.some(p => change.removed.has(p.id)) ? change.removed : undefined;
  for (;;) {
    const next: Frontier = new Map();
    for (const variant of schedule.variants) {
      if (variant.phase !== phase) continue;
      if (variant.pivot && !delta.get(variant.pivot.predicate.id)?.size) continue;
      join(variant, tables, delta, next, work, phase === 'insert' ? dropped : undefined, origins, tally);
    }
    if (phase === 'insert') {
      if (dropped) for (const variant of schedule.negated) if (dropped.get(variant.pivot!.predicate.id)?.size) join(variant, tables, delta, next, work, dropped, undefined, tally);
      for (const { id, row, key } of back) relationOf(next, id, tables[id].aggregate).add(row, key);
    }
    if (tally) {
      const [{ id }] = predicates, table = tables[id], sums = past.sums!;
      tally.count(sums, 1);
      for (const [key, { row, sum }] of tally.entries()) {
        const holder = table.holder(key), before = holder ? holder[holder.length - 1] as bigint : 0n;
        if (!sums.has(key)) { table.remove(holder!, key); relationOf(lost, id).add(holder!); }
        else if (!holder || sum) { relationOf(next, id, 'sum').add([...row.slice(0, -1), before + sum], key); work.novel++; }
      }
    }
    if (phase === 'round') rounds++;
    if (!next.size) break;
    if (improves && rounds === PATIENCE / 2) origins = new Map();
    if (improves && rounds === patience) {
      const last = [...next.values()].map(rows => origins!.get([...rows.rows()].at(-1)!)).find(o => o), error = endless(originsOf(last));
      if (error) throw error;
      patience *= 2;
    }
    past.top++;
    for (const [id, rows] of next) {
      const table = tables[id], all = relationOf(added, id, table.aggregate);
      for (const [key, row] of rows.entries()) {
        // For everybody who has read the relation before this batch, a row that a better one replaces is lost.
        const holder = table.holder(key);
        if (holder) if (!all.has(holder, key)) relationOf(lost, id).add(holder); else past.heights?.delete(holder);
        table.add(row, key);
        past.heights?.set(row, past.top);
        all.add(row, key);
      }
    }
    log?.push(predicates.map(p => tables[p.id].size));
    if (!recursive) break;
    delta = next;
    phase = 'round';
  }
  return Object.freeze({ ...work, mode, rounds, predicates: Object.freeze(predicates.map(p => p.name)) });
}
