import type { Binding, Matrix, Path, Row } from './matrix.ts';
import { specialize, split } from './matrix.ts';
import type { Choice, Strategy } from './strategy.ts';
import type { Tag } from './types.ts';

type Target = { readonly clause: string; readonly bindings: readonly Binding[]; readonly source?: string };
export type Node =
  | { readonly kind: 'fail' }
  | ({ readonly kind: 'accept' } & Target)
  | ({ readonly kind: 'guard'; readonly predicate: string; readonly yes: number; readonly no: number } & Target)
  | { readonly kind: 'switch'; readonly path: Path; readonly arms: readonly (readonly [Tag, number])[]; readonly fallback?: number };

export interface Graph {
  readonly entry: number;
  readonly nodes: readonly Node[];
  readonly subjects: number;
  readonly treeSize: number;
}

function ready(row: Row) {
  return row.patterns.every(p => p.kind === 'any');
}

// A leftmost policy needs only the winning column. Memoize partitions on
// demand so that inspecting a score and emitting its arms use the same rows.
function partition(m: Matrix, i: number) {
  const { heads, missing } = split(m, i);
  const arms = heads.map(h => ({ tag: h.tag, next: specialize(m, i, h) }));
  const fallback = missing ? specialize(m, i) : undefined;
  return { arms, fallback };
}

function decisive(m?: Matrix) {
  const first = m?.rows[0];
  return first && first.clause.guard === undefined && ready(first) ? 1 : 0;
}

function choose(m: Matrix, strategy: Strategy) {
  const choices: Choice[] = [];
  const partitions = new Map<number, ReturnType<typeof partition>>();
  function get(i: number) {
    const result = partitions.get(i) ?? partition(m, i);
    partitions.set(i, result);
    return result;
  }
  m.columns.forEach(({ path }, column) => {
    if (!m.rows.some(r => r.patterns[column].kind !== 'any')) return;
    choices.push({
      column, path,
      get immediate() {
        const { arms, fallback } = get(column);
        return arms.reduce((n, arm) => n + decisive(arm.next), decisive(fallback));
      },
    });
  });
  const choice = strategy.choose(choices);
  if (!choices.includes(choice)) throw Error('strategy must return an eligible choice');
  return { path: choice.path, ...get(choice.column) };
}

/** Child indices have already been interned when we emit their parent.
 * A key includes both continuations, the source clause and every binding path. */
export function compile(m: Matrix, strategy: Strategy): Graph {
  const nodes: Node[] = [];
  const index = new Map<string, number>();
  let treeSize = 0;
  function emit(node: Node): number {
    treeSize++;
    const key = JSON.stringify(node);
    const existing = index.get(key);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    nodes.push(node);
    index.set(key, id);
    return id;
  }

  function visit(m: Matrix): number {
    const first = m.rows[0];
    if (!first) return emit({ kind: 'fail' });
    if (ready(first)) {
      const { id, guard, source } = first.clause;
      const bindings = first.bindings.slice();
      first.patterns.forEach((p, i) => {
        if (p.kind === 'any' && p.name !== undefined) bindings.push({ name: p.name, path: m.columns[i].path });
      });
      const target = { clause: id, bindings, source };
      const yes = emit({ kind: 'accept', ...target });
      if (guard === undefined) return yes;
      // Source priority applies to entire clauses, even after or-patterns
      // have expanded into several adjacent rows with different bindings.
      const no = visit({ ...m, rows: m.rows.filter(r => r.clause !== first.clause) });
      return emit({ kind: 'guard', predicate: guard, ...target, yes, no });
    }
    const { path, arms, fallback } = choose(m, strategy);
    return emit({
      kind: 'switch', path,
      arms: arms.map(({ tag, next }) => [tag, visit(next)] as const),
      fallback: fallback && visit(fallback),
    });
  }
  const entry = visit(m);
  return { entry, nodes, subjects: m.columns.length, treeSize };
}
