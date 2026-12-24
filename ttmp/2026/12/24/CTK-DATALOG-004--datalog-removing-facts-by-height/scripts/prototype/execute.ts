import type { Best, Row, Value } from './parser.ts';
import type { BoundAtom, Operand } from './resolve.ts';
import { noInteger } from './resolve.ts';
import type { JoinStep, Plan, Schedule } from './plan.ts';
import { PATIENCE, endless, originsOf } from './origins.ts';
import type { Origin } from './origins.ts';
import { Relation } from './relation.ts';

export type Frontier = Map<number, Relation>;
export function emptyWork() {
  return { scans: 0, probes: 0, indexBuilds: 0, visited: 0, attempts: 0, novel: 0 };
}
export type Work = ReturnType<typeof emptyWork>;

export function relationOf(frontier: Frontier, id: number, best?: Best): Relation {
  let relation = frontier.get(id);
  if (!relation) frontier.set(id, relation = new Relation(best));
  return relation;
}

/** For the experiments: how a row that is found later gets its height, and how the first heights are read from the tables. */
export const tune = { heights: 'match' as 'match' | 'clock', first: 'position' as 'position' | 'rounds', eager: false, blind: false, byKey: undefined as Map<string, number> | undefined };

/**
 * What a group remembers between batches. `matches`: what computing it again would make. `order`: for a group of several
 * relations, the sizes of all of them after each round. `heights`: a number for each row, from the first removal on.
 */
export interface Past { matches: number; order?: number[][]; heights?: Map<Row, number>; top: number; broken?: boolean }

function equal(left: Value, right: Value) {
  return left === right || (typeof left === 'object' && typeof right === 'object' && left.text === right.text);
}

/** What one step of a plan reads: the rows of `from`, but not those of `except`. */
export interface Reads { readonly from: readonly Relation[]; readonly except?: { has(row: Row): boolean } }

// A slot has a unique first writer in this plan. After backtracking, another
// candidate overwrites every newly bound slot before any downstream read.
/**
 * Every match of a plan. `found` gets the head's row and the row of each step, and can end the search with `true`. With
 * `asked`, only matches that give this row. The search also ends with `true` when `work.visited` would exceed `budget`.
 */
export function match(plan: Plan, reads: readonly Reads[], isAbsent: (atom: BoundAtom, row: Row) => boolean, work: Work, found: (row: Row, rows: readonly Row[]) => boolean | void, asked?: Row, budget = Infinity): boolean {
  const slots: Value[] = [], rows: Row[] = [], { steps } = plan;
  const read = (op: Operand) => typeof op === 'number' ? slots[op] : op;
  const { head: { predicate, args }, sum } = plan.rule;
  const free = (absent: readonly BoundAtom[]) => absent.every(a => isAbsent(a, a.args.map(read)));
  function visit(pc: number): boolean {
    if (pc === steps.length) {
      if (sum) slots[sum.slot] = sum.of.reduce((total: bigint, x) => {
        const value = read(x);
        if (typeof value !== 'bigint') throw noInteger(predicate, value);
        return total + value;
      }, 0n);
      return found(args.map(read), rows) === true;
    }
    const { atom, key, writes, absent } = steps[pc], { from, except } = reads[pc];
    if (key.length) work.probes++;
    else work.scans++;
    const values = key.length ? key.map(i => read(atom.args[i])) : undefined;
    for (let k = 0; k < from.length; k++) {
      rows: for (const row of values ? from[k].probe(key, values, work) : from[k].rows()) {
        if (work.visited >= budget) return true;
        work.visited++;
        if (except?.has(row)) continue;
        for (let i = 0; i < row.length; i++) {
          const op = atom.args[i];
          if (writes[i] && typeof op === 'number') slots[op] = row[i];
          else if (!equal(read(op), row[i])) continue rows;
        }
        rows[pc] = row;
        if ((!absent.length || free(absent)) && visit(pc + 1)) return true;
      }
    }
    return false;
  }
  if (asked) for (let i = 0; i < args.length; i++) {
    const op = args[i];
    if (op === sum?.slot) continue;
    if (typeof op === 'number' && slots[op] === undefined) slots[op] = asked[i];
    else if (!equal(read(op), asked[i])) return false;
  }
  return free(plan.absent) && visit(0);
}

function join(plan: Plan, current: Relation[], delta: Frontier, dropped: Frontier | undefined, next: Frontier, work: Work, heights: Map<Row, number> | undefined, levels: Map<Row, number>, inside: (id: number) => boolean, origins?: Map<Row, Origin>) {
  const { predicate, predicate: { id: target, best } } = plan.rule.head, { pivot } = plan;
  // A row of a delta is the same object as in its table. So a set of objects finds it, and no text key is built per candidate.
  const reads = plan.steps.map(({ atom, view }): Reads => {
    const id = atom.predicate.id;
    if (view === 'delta') return { from: [(atom.negated ? dropped! : delta).get(id)!] };
    return { from: [current[id]], except: view === 'old' ? new Set(delta.get(id)?.rows()) : undefined };
  });
  const passing = origins && plan.passes.map(a => plan.steps.findIndex(s => s.atom === a));
  const inner = heights && tune.heights === 'match' ? plan.steps.flatMap((s, k) => inside(s.atom.predicate.id) ? [k] : []) : undefined;
  const isAbsent = dropped && pivot ? (a: BoundAtom, row: Row) => !current[a.predicate.id].has(row) && !(a.occurrence < pivot.occurrence && dropped.get(a.predicate.id)?.has(row)) : (a: BoundAtom, row: Row) => !current[a.predicate.id].has(row);
  match(plan, reads, isAbsent, work, (row, rows) => {
    work.attempts++;
    const key = current[target].keyOf(row);
    if (current[target].covers(row, key)) return;
    if (!relationOf(next, target, best).add(row, key)) return;
    work.novel++;
    if (inner?.length) levels.set(row, 1 + inner.reduce((h, k) => Math.max(h, heights!.get(rows[k])!), 0));
    // The pivot is a new row. If its value is not in the sum, another new row may pass its value on. Old rows alone do
    // so only when a key or a plain row is new, and that ends.
    if (origins && best) {
      const k = passing!.find((k, i) => plan.passes[i] === pivot || delta.get(plan.passes[i].predicate.id)?.has(rows[k]));
      origins.set(row, { predicate, row, from: k === undefined ? undefined : origins.get(rows[k]) });
    }
  });
}

export type Mode = 'initial' | 'insert' | 'repair' | 'rebuild';
export interface ComponentWork extends Work {
  readonly predicates: readonly string[];
  readonly mode: Mode;
  readonly rounds: number;
  /** What a repair did before it looked for new rows: matches that are gone, searches for another match, rows taken out. */
  readonly followed?: number;
  readonly searches?: number;
  readonly searched?: number;
  readonly limit?: number;
  readonly out?: number;
  readonly back?: number;
}

/** Rows that a repair puts back, with the key and the height of each. */
export type Back = readonly { readonly id: number; readonly row: Row; readonly key: string; readonly height: number }[];

// Tables contain the completed prior round. Only next is writable while one
// round runs. An old view is current minus that predicate's delta. A rule can fail in any round. So `added` and `lost`
// belong to the caller, who can then take back what has been done.
export function evaluate(schedule: Schedule, tables: Relation[], mode: Mode, inserted: Frontier, added: Frontier, lost: Frontier, past?: Past, dropped?: Frontier, back: Back = []): Work & { rounds: number } {
  const work = emptyWork(), { improves, recursive, predicates } = schedule.component, members = new Set(predicates.map(p => p.id)), inside = (id: number) => members.has(id);
  let origins: Map<Row, Origin> | undefined, patience = PATIENCE;
  let delta = inserted, rounds = 0;
  let phase: Plan['phase'] = mode === 'insert' || mode === 'repair' ? 'insert' : 'seed';
  for (;;) {
    const next: Frontier = new Map(), levels = new Map<Row, number>();
    for (const variant of schedule.variants) {
      if (variant.phase !== phase) continue;
      if (variant.pivot && !delta.get(variant.pivot.predicate.id)?.size) continue;
      join(variant, tables, delta, phase === 'insert' ? dropped : undefined, next, work, past?.heights, levels, inside, origins);
    }
    if (phase === 'insert' && dropped) for (const variant of schedule.negated) if (dropped.get(variant.pivot!.predicate.id)?.size) join(variant, tables, delta, dropped, next, work, past?.heights, levels, inside, origins);
    if (phase === 'insert') for (const { id, row, key, height } of back) {
      if (!tables[id].covers(row, key) && relationOf(next, id, tables[id].best).add(row, key)) levels.set(row, height);
    }
    if (phase === 'round') rounds++;
    if (!next.size) break;
    if (improves && rounds === PATIENCE / 2) origins = new Map();
    if (improves && rounds === patience) {
      const last = [...next.values()].map(rows => origins!.get([...rows.rows()].at(-1)!)).find(o => o), error = endless(originsOf(last));
      if (error) throw error;
      patience *= 2;
    }
    if (past) past.top++;
    for (const [id, rows] of next) {
      const table = tables[id], all = relationOf(added, id, table.best);
      for (const [key, row] of rows.entries()) {
        // For everybody who has read the relation before this batch, a row that a better one replaces is lost.
        const holder = table.holder(key);
        if (holder) if (!all.has(holder, key)) relationOf(lost, id).add(holder); else past?.heights?.delete(holder);
        table.add(row, key);
        past?.heights?.set(row, tune.heights === 'clock' ? past.top : levels.get(row) ?? 1);
        all.add(row, key);
        tune.byKey?.set(key, rounds);
      }
    }
    past?.order?.push(predicates.map(p => tables[p.id].size));
    if (!recursive) break;
    delta = next;
    phase = 'round';
  }
  return { ...work, rounds };
}
