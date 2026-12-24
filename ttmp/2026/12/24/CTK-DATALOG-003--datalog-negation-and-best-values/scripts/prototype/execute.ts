import type { Best, Row, Value } from './parser.ts';
import type { BoundAtom, Operand } from './resolve.ts';
import type { Plan, Schedule } from './plan.ts';
import { Relation, tupleKey } from './relation.ts';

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

function equal(left: Value, right: Value) {
  return left === right || (typeof left === 'object' && typeof right === 'object' && left.text === right.text);
}

/** A best value, and the row of the round before whose value is a part of it. */
interface Origin { readonly id: number; readonly row: Row; readonly from?: Origin }

/**
 * If a value was made from an earlier value of the same key, then these rules have made a better value from their own
 * result, and they can do so again without end. There are only so many keys, and only so many rows without an origin. So
 * a program that never ends has such a line behind every row that is late enough.
 */
function circle(last: Origin): readonly Origin[] | undefined {
  const line: Origin[] = [], seen = new Map<string, number>();
  for (let at: Origin | undefined = last; at; at = at.from) {
    const key = at.id + ' ' + tupleKey(at.row.slice(0, -1)), first = seen.get(key);
    if (first !== undefined) return line.slice(first).reverse();
    seen.set(key, line.push(at) - 1);
  }
}
export const endless = (kind: Best, circle: readonly { name: string; row: Row }[]) => {
  const names = circle.map(({ name, row }) => `${name}(${row.slice(0, -1).map(v => typeof v === 'object' ? JSON.stringify(v.text) : v).join()})`);
  const shown = names.length > 8 ? [...names.slice(0, 7), `… ${names.length - 7} more`] : names;
  return Error(`the ${kind} improves without end, each time around ${[...shown, names[0]].join(' -> ')}`);
};
/** The first check for such a circle, and then whenever the number of rounds has doubled. */
export const PATIENCE = 64;

// A slot has a unique first writer in this plan. After backtracking, another
// candidate overwrites every newly bound slot before any downstream read.
function join(plan: Plan, current: Relation[], delta: Frontier, next: Frontier, work: Work, origins?: Map<Row, Origin>) {
  const slots: Value[] = [];
  const read = (op: Operand) => typeof op === 'number' ? slots[op] : op;
  const { head, sum } = plan.rule, { best } = head.predicate;
  const free = (absent: readonly BoundAtom[]) => absent.every(a => !current[a.predicate.id].has(a.args.map(read)));
  const passed: Row[] = [];                                           // for each goal of plan.passes, its row
  // A row of a delta is the same object as in its table. So a set of objects finds it, and no text key is built per candidate.
  const recent = new Map<number, ReadonlySet<Row>>();
  for (const { atom, view } of plan.steps) if (view === 'old') recent.set(atom.predicate.id, new Set(delta.get(atom.predicate.id)?.rows()));
  function visit(pc: number) {
    if (pc === plan.steps.length) {
      work.attempts++;
      if (sum) slots[sum.slot] = sum.of.reduce((total: bigint, x) => {
        const value = read(x);
        if (typeof value !== 'bigint') throw Error(`${head.predicate.name}: ${best} needs integers, and ${typeof value === 'object' ? JSON.stringify(value.text) : value} is none`);
        return total + value;
      }, 0n);
      const id = head.predicate.id, row = head.args.map(read);
      if (current[id].covers(row) || !relationOf(next, id, best).add(row)) return;
      work.novel++;
      // The pivot is a new row. Without it, another new row may pass its value on. Old rows alone do so only when a key or
      // a plain row is new, and that ends.
      if (origins && best) origins.set(row, { id, row, from: origins.get(passed.find((r, k) => plan.passes[k] === plan.pivot || delta.get(plan.passes[k].predicate.id)?.has(r))!) });
      return;
    }
    const { atom, view, key, writes, absent } = plan.steps[pc], passing = plan.passes.indexOf(atom);
    const id = atom.predicate.id;
    const table = view === 'delta' ? delta.get(id)! : current[id];
    const except = view === 'old' ? recent.get(id) : undefined;
    if (key.length) work.probes++;
    else work.scans++;
    const candidates = key.length
      ? table.probe(key, key.map(i => read(atom.args[i])), work)
      : table.rows();
    rows: for (const row of candidates) {
      work.visited++;
      if (except?.has(row)) continue;
      for (let i = 0; i < row.length; i++) {
        const op = atom.args[i];
        if (writes[i] && typeof op === 'number') slots[op] = row[i];
        else if (!equal(read(op), row[i])) continue rows;
      }
      if (origins && passing >= 0) passed[passing] = row;
      if (free(absent)) visit(pc + 1);
    }
  }
  if (free(plan.absent)) visit(0);
}

export type Mode = 'initial' | 'insert' | 'rebuild';
export interface ComponentWork extends Work {
  readonly predicates: readonly string[];
  readonly mode: Mode;
  readonly rounds: number;
}

// Tables contain the completed prior round. Only next is writable while one
// round runs. An old view is current minus that predicate's delta.
// `added` and `lost` belong to the caller, who can take the work back if a rule fails.
export function evaluate(schedule: Schedule, tables: Relation[], mode: Mode, inserted: Frontier, added: Frontier, lost: Frontier) {
  const work = emptyWork(), { improves, recursive, predicates } = schedule.component;
  let origins: Map<Row, Origin> | undefined, patience = PATIENCE;
  let delta = inserted, rounds = 0;
  let phase: Plan['phase'] = mode === 'insert' ? 'insert' : 'seed';
  for (;;) {
    const next: Frontier = new Map();
    for (const variant of schedule.variants) {
      if (variant.phase !== phase) continue;
      if (variant.pivot && !delta.get(variant.pivot.predicate.id)?.size) continue;
      join(variant, tables, delta, next, work, origins);
    }
    if (phase === 'round') rounds++;
    if (!next.size) break;
    if (improves && rounds === PATIENCE / 2) origins = new Map();
    if (improves && rounds === patience) {
      const [last] = [...next.values()].flatMap(rows => origins!.get([...rows.rows()].at(-1)!) ?? []), found = last && circle(last);
      if (found) throw endless(predicates.find(p => p.id === found[0].id)!.best!, found.map(({ id, row }) => ({ row, name: predicates.find(p => p.id === id)!.name })));
      patience *= 2;
    }
    for (const [id, rows] of next) for (const row of rows.rows()) {
      // For everybody who has read the relation before this batch, a row that a better one replaces is lost.
      const holder = tables[id].holder(row);
      if (holder && !added.get(id)?.has(holder)) relationOf(lost, id).add(holder);
      tables[id].add(row);
      relationOf(added, id, tables[id].best).add(row);
    }
    if (!recursive) break;
    delta = next;
    phase = 'round';
  }
  const stats: ComponentWork = { ...work, mode, rounds,
    predicates: Object.freeze(predicates.map(p => p.name)) };
  return Object.freeze(stats);
}
