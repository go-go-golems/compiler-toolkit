import type { Row, Value } from './parser.ts';
import type { BoundAtom, Operand } from './resolve.ts';
import type { Plan, Schedule } from './plan.ts';
import { Relation } from './relation.ts';

export type Frontier = Map<number, Relation>;
export function emptyWork() {
  return { scans: 0, probes: 0, indexBuilds: 0, visited: 0, attempts: 0, novel: 0 };
}
export type Work = ReturnType<typeof emptyWork>;

export function relationOf(frontier: Frontier, id: number): Relation {
  let relation = frontier.get(id);
  if (!relation) frontier.set(id, relation = new Relation());
  return relation;
}

function equal(left: Value, right: Value) {
  return left === right || (typeof left === 'object' && typeof right === 'object' && left.text === right.text);
}

// A slot has a unique first writer in this plan. After backtracking, another
// candidate overwrites every newly bound slot before any downstream read.
function join(plan: Plan, current: Relation[], delta: Frontier, next: Frontier, work: Work) {
  const slots: Value[] = [];
  const read = (op: Operand) => typeof op === 'number' ? slots[op] : op;
  const { head } = plan.rule;
  const free = (absent: readonly BoundAtom[]) => absent.every(a => !current[a.predicate.id].has(a.args.map(read)));
  // A row of a delta is the same object as in its table. So a set of objects finds it, and no text key is built per candidate.
  const recent = new Map<number, ReadonlySet<Row>>();
  for (const { atom, view } of plan.steps) if (view === 'old') recent.set(atom.predicate.id, new Set(delta.get(atom.predicate.id)?.rows()));
  function visit(pc: number) {
    if (pc === plan.steps.length) {
      work.attempts++;
      const id = head.predicate.id, row = head.args.map(read);
      if (!current[id].has(row) && relationOf(next, id).add(row)) work.novel++;
      return;
    }
    const { atom, view, key, writes, absent } = plan.steps[pc];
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
export function evaluate(schedule: Schedule, tables: Relation[], mode: Mode, inserted: Frontier) {
  const work = emptyWork();
  const added: Frontier = new Map();
  let delta = inserted, rounds = 0;
  let phase: Plan['phase'] = mode === 'insert' ? 'insert' : 'seed';
  for (;;) {
    const next: Frontier = new Map();
    for (const variant of schedule.variants) {
      if (variant.phase !== phase) continue;
      if (variant.pivot && !delta.get(variant.pivot.predicate.id)?.size) continue;
      join(variant, tables, delta, next, work);
    }
    if (phase === 'round') rounds++;
    if (!next.size) break;
    for (const [id, rows] of next) for (const row of rows.rows()) {
      tables[id].add(row);
      relationOf(added, id).add(row);
    }
    if (!schedule.component.recursive) break;
    delta = next;
    phase = 'round';
  }
  const stats: ComponentWork = { ...work, mode, rounds,
    predicates: Object.freeze(schedule.component.predicates.map(p => p.name)) };
  return { added, stats: Object.freeze(stats) };
}
