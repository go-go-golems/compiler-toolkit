// Taking rows out of a group without computing it again. Every row of a recursive group has a height, and some match gives
// it from lower rows of the group. A row that loses a match stays if there is still such a match.
import type { Row, Value } from './parser.ts';
import type { BoundAtom, Operand } from './resolve.ts';
import { noInteger } from './resolve.ts';
import type { JoinStep, Plan, Schedule } from './plan.ts';
import type { Relation } from './relation.ts';
import { emptyWork, equal, relationOf } from './execute.ts';
import type { Back, Change, Frontier, Past, Tally } from './execute.ts';

// The weights are about right for both databases: a repair was between 1.2 and 4.9 times as expensive as its estimate
// without HERE in linear memory, and about twice in the middle.
/** To look for a row, take one out or compute one costs about as much as to read so many rows. */
export const ROW = 8;
/** To read a row costs more here than in a full computation: its height is looked at, too, and most rows do not fit. */
export const HERE = 2;

/**
 * The heights of all rows, read from the order of the tables: a map keeps its rows in the order in which they came, and
 * the rows of a match came before the row that it gave.
 */
export function rank({ component: { predicates } }: Schedule, tables: readonly Relation[], order: NonNullable<Past['order']>): Pick<Past, 'heights' | 'top'> {
  const heights = new Map<Row, number>();
  let top = 0;
  if (order === 'rows') for (const row of tables[predicates[0].id].rows()) heights.set(row, ++top);
  else predicates.forEach(({ id }, k) => {
    let at = 0, round = 0;
    for (const row of tables[id].rows()) { while (order[round][k] <= at) round++; at++; heights.set(row, round + 1); }
    top = Math.max(top, order.length);
  });
  return { heights, top };
}

/** The smallest number first. */
class Heap {
  readonly #xs: number[] = [];
  get size() { return this.#xs.length; }
  push(x: number) {
    const xs = this.#xs;
    let i = xs.push(x) - 1;
    for (let up; i && xs[up = (i - 1) >> 1] > x; i = up) xs[i] = xs[up];
    xs[i] = x;
  }
  pop(): number {
    const xs = this.#xs, least = xs[0], x = xs.pop()!, n = xs.length;
    if (n) {
      let i = 0;
      for (let c; (c = 2 * i + 1) < n; i = c) { if (c + 1 < n && xs[c + 1] < xs[c]) c++; if (xs[c] >= x) break; xs[i] = xs[c]; }
      xs[i] = x;
    }
    return least;
  }
}

/** What one step of a plan reads: the rows of `from`, but not those of `except`. */
interface Reads { readonly from: readonly Relation[]; readonly except?: { has(row: Row): boolean } }
interface Search {
  readonly reads: readonly Reads[];
  isAbsent(goal: BoundAtom, row: Row): boolean;
  /** Only matches that give this row. A best value may differ. */
  readonly asked?: Row;
  /** Gets the row that each match gives, and can end the search with `true`. */
  found(row: Row): boolean | void;
}
interface Held { readonly id: number; readonly row: Row; readonly key: string; readonly height: number }

/**
 * Which rows have to go? Nothing in the tables changes here. They have the new rows of other groups already, and not the
 * lost ones. `gone`: the rows of this group that go. `back`: for those of them that have another match, the row to put
 * back. Without `gone`, the work would have been more than `limit`.
 * In a relation of sums, no row has to be searched for: `tally` gets the lost matches, and that is all.
 */
export function retract(schedule: Schedule, tables: readonly Relation[], { added, removed }: Change, ranks: () => Map<Row, number> | undefined, limit: number, tally?: Tally) {
  const { variants, negated, checks, component: { predicates } } = schedule, work = emptyWork(), members = new Set(predicates.map(p => p.id));
  const fresh = new Map([...added].map(([id, rows]) => [id, new Set(rows.rows())] as const));
  // `out` has the rows of `gone`, and `followed` those of them whose matches have been followed.
  const out = new Set<Row>(), followed = new Set<Row>(), gone: Held[] = [], first: Held[] = [];
  const waiting = new Map<number, Held[]>(), known = new Set<Row>(), heap = new Heap();
  const most = limit / HERE;
  // What is certain is spent at once: each row in doubt is searched for, and each one that goes out for a second time. So
  // a repair that gives up would have done so in any case.
  let spent = 0, matches = 0, heights: Map<Row, number> | undefined;
  const result = (rest: { gone?: readonly Held[]; back?: Back } = {}) => ({ matches, searches: known.size + gone.length, searched: work.visited, ...rest });

  /** Every match of a plan, until `found` or the limit ends it. A slot has a unique first writer, as in `join`. */
  function search({ rule: { head: { predicate, args }, sum }, steps, absent }: Plan, { reads, isAbsent, asked, found }: Search): boolean {
    const slots: Value[] = [];
    const read = (op: Operand) => typeof op === 'number' ? slots[op] : op;
    const free = (goals: readonly BoundAtom[]) => goals.every(a => isAbsent(a, a.args.map(read)));
    function visit(pc: number): boolean {
      if (pc === steps.length) {
        if (sum) slots[sum.slot] = sum.of.reduce((total: bigint, x) => {
          const value = read(x);
          if (typeof value !== 'bigint') throw noInteger(predicate, value);
          return total + value;
        }, 0n);
        return found(args.map(read)) === true;
      }
      const { atom, key, writes, absent } = steps[pc], { from, except } = reads[pc], values = key.map(i => read(atom.args[i]));
      for (const table of from) {
        // With all columns known, or all but an aggregate, no index is needed. It would cost a text key for each row.
        const columns = atom.args.length - (table.aggregate ? 1 : 0), one = key[columns - 1] === columns - 1 ? table.starting(values, columns) : null;
        rows: for (const row of one ? [one] : one === undefined ? [] : key.length ? table.probe(key, values, work) : table.rows()) {
          if (spent >= most) return true;
          spent++;
          work.visited++;
          if (except?.has(row)) continue;
          for (let i = 0; i < row.length; i++) {
            const op = atom.args[i];
            if (writes[i] && typeof op === 'number') slots[op] = row[i];
            else if (!equal(read(op), row[i])) continue rows;
          }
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
    return free(absent) && visit(0);
  }

  // A lost match is one of the version before. Its rows are the kept ones and the removed ones. Each is found once: from
  // its first removed row, and if it has none, from its first row that is out.
  const kept = (id: number): Reads => ({ from: [tables[id]], except: fresh.get(id) });
  const wasThere = (id: number, row: Row) => !!removed.get(id)?.has(row) || tables[id].has(row) && !added.get(id)?.has(row);
  function follow(plan: Plan, delta: Frontier, lost: (held: Omit<Held, 'height'>) => void) {
    const pivot = plan.pivot!, round = plan.phase === 'round', { id } = plan.rule.head.predicate;
    const before = (a: BoundAtom) => round || a.occurrence < pivot.occurrence;
    search(plan, {
      reads: plan.steps.map(({ atom, view }: JoinStep): Reads => {
        const id = atom.predicate.id;
        if (view === 'delta') return { from: [delta.get(id)!] };
        if (members.has(id)) return { from: [tables[id]], except: view === 'old' ? out : followed };
        return before(atom) || !removed.has(id) ? kept(id) : { from: [tables[id], removed.get(id)!], except: fresh.get(id) };
      }),
      isAbsent: (a, row) => !wasThere(a.predicate.id, row) && !(before(a) && tables[a.predicate.id].has(row)),
      found(made) {
        matches++;
        const key = tables[id].keyOf(made);
        if (tally) return tally.add(made, key, -1);
        const row = tables[id].get(made, key);
        if (row && !known.has(row)) lost({ id, row, key });
      },
    });
  }
  function doubt(row: Row) { known.add(row); spent += ROW; }
  function wait(held: Held) {
    let same = waiting.get(held.height);
    if (!same) { waiting.set(held.height, same = []); heap.push(held.height); }
    same.push(held);
  }
  /** The matches that give this row, or its key, and use only rows that are not out and lower than `height`. */
  function find({ id, row }: Held, height: number, found: Search['found']) {
    const except = { has: (r: Row) => out.has(r) || height < Infinity && heights!.get(r)! >= height };
    const isAbsent = (a: BoundAtom, row: Row) => !tables[a.predicate.id].has(row);
    for (const plan of checks) if (plan.rule.head.predicate.id === id) {
      const reads = plan.steps.map(({ atom }): Reads => ({ from: [tables[atom.predicate.id]], except: members.has(atom.predicate.id) ? except : undefined }));
      if (search(plan, { reads, isAbsent, asked: row, found })) return;
    }
  }
  const last = (row: Row) => row[row.length - 1] as bigint;
  const stays = (held: Held) => {
    const { aggregate } = tables[held.id];
    let yes = false;
    find(held, heights ? held.height : Infinity, row => yes = !aggregate || last(row) === last(held.row));
    return yes;
  };

  const start = (held: Omit<Held, 'height'>) => { doubt(held.row); first.push({ ...held, height: 0 }); };
  for (const plan of variants) if (plan.phase === 'insert' && removed.get(plan.pivot!.predicate.id)?.size) follow(plan, removed, start);
  for (const plan of negated) if (added.get(plan.pivot!.predicate.id)?.size) follow(plan, added, start);
  if (spent >= most) return result();
  if (tally) return result({ gone });
  heights = ranks();
  for (const held of first) wait(heights ? { ...held, height: heights.get(held.row)! } : held);
  while (heap.size) {
    const height = heap.pop(), delta: Frontier = new Map(), rows = waiting.get(height)!;
    waiting.delete(height);
    for (const held of rows) {
      if (!stays(held)) { gone.push(held); spent += 2 * ROW; out.add(held.row); relationOf(delta, held.id, tables[held.id].aggregate).add(held.row, held.key); }
      if (spent >= most) return result();
    }
    if (!heights || !delta.size) continue;
    for (const plan of variants) if (plan.phase === 'round' && delta.has(plan.pivot!.predicate.id)) follow(plan, delta, held => {
      const at = heights!.get(held.row)!;
      if (at > height) { doubt(held.row); wait({ ...held, height: at }); }  // a lower row stands on other matches
    });
    if (spent >= most) return result();
    for (const rows of delta.values()) for (const row of rows.rows()) followed.add(row);
  }
  const back: Back[number][] = [];
  for (const held of gone) {
    const { aggregate } = tables[held.id];
    let row: Row | undefined;
    find(held, Infinity, made => {
      if (!row || (aggregate === 'min' ? last(made) < last(row) : last(made) > last(row))) row = made;
      return !aggregate;
    });
    if (spent >= most) return result();
    if (row) back.push({ id: held.id, row, key: held.key });
  }
  return result({ gone, back });
}
