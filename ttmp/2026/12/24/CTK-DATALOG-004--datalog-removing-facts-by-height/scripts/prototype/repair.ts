// Taking rows out of a group without computing it again. Every row of a recursive group has a height, and some match gives
// it from lower rows of the group. A row that loses a match stays if there is still such a match.
import type { Row } from './parser.ts';
import type { BoundAtom } from './resolve.ts';
import type { JoinStep, Plan, Schedule } from './plan.ts';
import type { Relation } from './relation.ts';
import { emptyWork, match, relationOf, tune } from './execute.ts';
import type { Back, Frontier, Past, Reads } from './execute.ts';

/** What changed in the relations that a group reads. The tables have the new rows already, and not the lost ones. */
export interface Change { readonly added: Frontier; readonly removed: Frontier }
interface Held { readonly id: number; readonly row: Row; readonly key: string; readonly height: number }

/**
 * The heights of all rows, read from the order of the tables: a map keeps its rows in the order in which they came, and
 * the rows of a match came before the row that it gave. Undefined if the order says nothing.
 */
export function rank({ component: { predicates } }: Schedule, tables: readonly Relation[], { order, broken }: Past): { heights: Map<Row, number>; top: number } | undefined {
  const heights = new Map<Row, number>();
  let top = 0;
  if (broken) return undefined;
  if (order) predicates.forEach(({ id }, k) => {
    let at = 0, round = 0;
    for (const row of tables[id].rows()) { while (order[round][k] <= at) round++; at++; heights.set(row, round + 1); }
    top = Math.max(top, order.length);
  });
  else if (predicates.length === 1) for (const row of tables[predicates[0].id].rows()) heights.set(row, ++top);
  else return undefined;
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

/** What a row costs that is looked for, taken out or computed: as much as reading so many rows. */
export const ROW = 8;
/** Reading a row costs more here than in a full computation: each one is looked up among the heights. */
const HERE = 2;

/**
 * Which rows have to go. Nothing in the tables changes here. `gone`: those rows. `back`: for those of them that have
 * another match, the row to put back. Without `gone`, the work would have been more than `limit`.
 */
export function retract(schedule: Schedule, tables: Relation[], { added, removed }: Change, ranks: () => Map<Row, number> | undefined, limit: number) {
  const { variants, negated, checks, component: { predicates } } = schedule, work = emptyWork(), members = new Set(predicates.map(p => p.id));
  const fresh = new Map([...added].map(([id, rows]) => [id, new Set(rows.rows())] as const));
  // rows that are out, and those of them whose matches have been followed
  const out = new Set<Row>(), followed = new Set<Row>(), gone: Held[] = [];
  const waiting = new Map<number, Held[]>(), known = new Set<Row>(), heap = new Heap();
  let searches = 0, matches = 0, heights: Map<Row, number> | undefined;
  // This many rows may still be read, counted from the start.
  const budget = () => limit / HERE - ROW * (searches + gone.length), tooMuch = () => work.visited >= budget();

  // A lost match is one of the version before. Its rows are the kept ones and the removed ones. Each is found once: from
  // its first removed row, and if it has none, from its first row that is out.
  const kept = (id: number): Reads => ({ from: [tables[id]], except: fresh.get(id) });
  const wasThere = (id: number, row: Row) => !!removed.get(id)?.has(row) || tables[id].has(row) && !added.get(id)?.has(row);
  const first: Held[] = [];
  function follow(plan: Plan, delta: Frontier, height: number) {
    const pivot = plan.pivot!, round = plan.phase === 'round';
    const reads = plan.steps.map(({ atom, view }: JoinStep): Reads => {
      const id = atom.predicate.id;
      if (view === 'delta') return { from: [delta.get(id)!] };
      if (members.has(id)) return { from: [tables[id]], except: view === 'old' ? out : followed };
      if (round || atom.occurrence < pivot.occurrence || !removed.has(id)) return kept(id);
      return { from: [tables[id], removed.get(id)!], except: fresh.get(id) };
    });
    const isAbsent = (a: BoundAtom, row: Row) => !wasThere(a.predicate.id, row) && !((round || a.occurrence < pivot.occurrence) && tables[a.predicate.id].has(row));
    const { id } = plan.rule.head.predicate;
    match(plan, reads, isAbsent, work, row => {
      matches++;
      const key = tables[id].keyOf(row), held = tables[id].get(row, key);
      if (!held || known.has(held)) return;
      if (!round) { known.add(held); first.push({ id, row: held, key, height: 0 }); return; }
      const at = heights!.get(held)!;
      if (at <= height && !tune.blind) return;                               // it stands on lower rows than this one
      known.add(held);
      wait({ id, row: held, key, height: at });
    }, undefined, budget());
  }
  function wait(held: Held) {
    let same = waiting.get(held.height);
    if (!same) { waiting.set(held.height, same = []); heap.push(held.height); }
    same.push(held);
  }
  const isAbsent = (a: BoundAtom, row: Row) => !tables[a.predicate.id].has(row);
  /** Look for matches of the new version that give this row, or its key. Only rows that are not out, and below `limit`. */
  function search({ id, row }: Held, limit: number, found: (row: Row, height: number) => boolean) {
    searches++;
    const most = budget(), except = { has: (r: Row) => out.has(r) || limit < Infinity && heights!.get(r)! >= limit };
    for (const plan of checks) if (plan.rule.head.predicate.id === id) {
      const inner = plan.steps.flatMap((s, k) => members.has(s.atom.predicate.id) ? [k] : []);
      const reads = plan.steps.map(({ atom }): Reads => members.has(atom.predicate.id) ? { from: [tables[atom.predicate.id]], except } : { from: [tables[atom.predicate.id]] });
      if (match(plan, reads, isAbsent, work, (r, rows) => found(r, inner.reduce((h, k) => Math.max(h, heights!.get(rows[k])!), 0)), row, most)) return;
    }
  }
  const last = (row: Row) => row[row.length - 1] as bigint;
  const supported = (held: Held) => {
    const { best } = tables[held.id];
    let yes = false;
    search(held, heights ? held.height : Infinity, row => yes = !best || last(row) === last(held.row));
    return yes;
  };

  for (const plan of variants) if (plan.phase === 'insert' && removed.get(plan.pivot!.predicate.id)?.size) follow(plan, removed, 0);
  for (const plan of negated) if (added.get(plan.pivot!.predicate.id)?.size) follow(plan, added, 0);
  if (tooMuch()) return { work, matches, searches };
  heights = ranks();
  for (const held of first) wait(heights ? { ...held, height: heights.get(held.row)! } : held);
  while (heap.size) {
    const height = heap.pop(), delta: Frontier = new Map(), rows = waiting.get(height)!;
    waiting.delete(height);
    for (const held of rows) if (tooMuch()) return { work, matches, searches }; else if (tune.blind || !supported(held)) { gone.push(held); out.add(held.row); relationOf(delta, held.id, tables[held.id].best).add(held.row, held.key); }
    if (!heights || !delta.size) continue;
    for (const plan of variants) if (plan.phase === 'round' && delta.has(plan.pivot!.predicate.id)) follow(plan, delta, height);
    if (tooMuch()) return { work, matches, searches };
    for (const rows of delta.values()) for (const row of rows.rows()) followed.add(row);
  }
  const back: Back[number][] = [];
  for (const held of gone) {
    if (tooMuch()) return { work, matches, searches };
    const { best } = tables[held.id];
    let row: Row | undefined, height = 0;
    search(held, Infinity, (r, h) => {
      if (row && !(best === 'min' ? last(r) < last(row) : last(r) > last(row))) return false;
      [row, height] = [r, h + 1];
      return !best;
    });
    if (row) back.push({ id: held.id, row, key: held.key, height });
  }
  return tooMuch() ? { work, matches, searches } : { work, matches, searches, gone, back };
}
