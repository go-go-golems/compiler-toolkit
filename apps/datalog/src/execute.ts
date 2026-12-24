import type { Best, Row, Value } from './parser.ts';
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

export function relationOf(frontier: Frontier, id: number, best?: Best): Relation {
  let relation = frontier.get(id);
  if (!relation) frontier.set(id, relation = new Relation(best));
  return relation;
}

function equal(left: Value, right: Value) {
  return left === right || (typeof left === 'object' && typeof right === 'object' && left.text === right.text);
}

// A slot has a unique first writer in this plan. After backtracking, another
// candidate overwrites every newly bound slot before any downstream read.
function join(plan: Plan, current: Relation[], delta: Frontier, next: Frontier, work: Work, origins?: Map<Row, Origin>) {
  const slots: Value[] = [];
  const read = (op: Operand) => typeof op === 'number' ? slots[op] : op;
  const { head: { predicate, args }, sum } = plan.rule, { id: target, best } = predicate;
  const free = (absent: readonly BoundAtom[]) => absent.every(a => !current[a.predicate.id].has(a.args.map(read)));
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
      if (current[target].covers(row, found) || !relationOf(next, target, best).add(row, found)) return;
      work.novel++;
      // The pivot is a new row. If its value is not in the sum, another new row may pass its value on. Old rows alone do
      // so only when a key or a plain row is new, and that ends.
      if (origins && best) origins.set(row, { predicate, row, from: origins.get(passed.find((r, k) => plan.passes[k] === plan.pivot || delta.get(plan.passes[k].predicate.id)?.has(r))!) });
      return;
    }
    const { atom, view, key, writes, absent } = plan.steps[pc], passing = origins ? plan.passes.indexOf(atom) : -1;
    const id = atom.predicate.id;
    const source = view === 'delta' ? delta.get(id)! : current[id];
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

export type Mode = 'initial' | 'insert' | 'rebuild';
export interface ComponentWork extends Work {
  readonly predicates: readonly string[];
  readonly mode: Mode;
  readonly rounds: number;
}

// Tables contain the completed prior round. Only next is writable while one
// round runs. An old view is current minus that predicate's delta. A rule can fail in any round. So `added` and `lost`
// belong to the caller, who can then take back what has been done.
export function evaluate(schedule: Schedule, tables: Relation[], mode: Mode, inserted: Frontier, added: Frontier, lost: Frontier): ComponentWork {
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
      const last = [...next.values()].map(rows => origins!.get([...rows.rows()].at(-1)!)).find(o => o), error = endless(originsOf(last));
      if (error) throw error;
      patience *= 2;
    }
    for (const [id, rows] of next) {
      const table = tables[id], all = relationOf(added, id, table.best);
      for (const [key, row] of rows.entries()) {
        // For everybody who has read the relation before this batch, a row that a better one replaces is lost.
        const holder = table.holder(key);
        if (holder && !all.has(holder, key)) relationOf(lost, id).add(holder);
        table.add(row, key);
        all.add(row, key);
      }
    }
    if (!recursive) break;
    delta = next;
    phase = 'round';
  }
  return Object.freeze({ ...work, mode, rounds, predicates: Object.freeze(predicates.map(p => p.name)) });
}
