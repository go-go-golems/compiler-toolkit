import { tk } from '@go-go-golems/compiler-toolkit';
import type { Term, Value } from './terms.ts';
import { mapVars } from './terms.ts';
import { specialize } from './ground.ts';
import type { Table, Index } from './tables.ts';
import type { Proof } from './unify.ts';

export type Goal =
  | { kind: 'eq'; left: Term; right: Term }
  | { kind: 'fresh'; names: string[]; body: Goal }
  | { kind: 'both' | 'either'; goals: Goal[] }
  | { kind: 'call'; name: string; args: Term[] };
export const eq = (left: Term, right: Term): Goal => ({ kind: 'eq', left, right });
export const both = (...goals: Goal[]): Goal => ({ kind: 'both', goals });
export const either = (...goals: Goal[]): Goal => ({ kind: 'either', goals });
export const fresh = (names: string[], ...goals: Goal[]): Goal => ({ kind: 'fresh', names, body: both(...goals) });
export const call = (name: string, ...args: Term[]): Goal => ({ kind: 'call', name, args });
export const succeed = both();
export const fail = either();

export type Relation = { params: string[]; body: Goal } | Table;
export interface Query { names: string[]; body: Goal; relations?: ReadonlyMap<string, Relation> }

export type Instruction =
  | { kind: 'unify'; source: string; left: Value; right: Value; next: number; proof?: Proof }
  | { kind: 'scan'; source: string; table: Table; args: Value[]; next: number; proof?: 'right'; index?: Index }
  | { kind: 'choice'; targets: number[] }
  | { kind: 'accept' | 'reject' };
export interface Plan {
  entry: number;
  nodes: Instruction[];
  outputs: Value[];
  variables: number;
}

// A goal is compiled with the instruction to execute on success. Each arm of a
// choice shares that instruction, so its incoming edges form an implicit join.
function lower({ names, body, relations }: Query): Plan {
  const nodes: Instruction[] = [];
  const emit = (node: Instruction) => nodes.push(node) - 1;
  let variables = 0;
  const allocate = (): Value => ({ variable: variables++ });
  const outputs = names.map(allocate);
  const active = new Set<string>();
  const checkedTables = new Set<Table>();

  function build(goal: Goal, scope: Map<string, Value>, next: number, source: string): number {
    const resolve = (term: Term) => mapVars<string, number>(term, name => {
      if (!scope.has(name)) throw new Error('unbound variable ' + name);
      return scope.get(name)!;
    });
    switch (goal.kind) {
      case 'eq':
        return emit({ kind: 'unify', left: resolve(goal.left), right: resolve(goal.right), next, source });
      case 'fresh': {
        const inner = new Map(scope);
        for (const name of goal.names) inner.set(name, allocate());
        return build(goal.body, inner, next, source + '.fresh');
      }
      case 'call': {
        const def = relations?.get(goal.name);
        if (!def || def.params.length !== goal.args.length) throw new Error('unknown relation or arity: ' + goal.name);
        if ('rows' in def) {
          // Scan specialization assumes every successful tuple grounds all arguments.
          if (!checkedTables.has(def)) {
            for (const row of def.rows) {
              if (row.length !== def.params.length) throw new Error('wrong row arity in ' + goal.name);
              for (const field of row)
                if (field !== null && typeof field !== 'string' && typeof field !== 'bigint')
                  throw new Error('expected atomic field in ' + goal.name);
            }
            checkedTables.add(def);
          }
          return emit({ kind: 'scan', source: source + '.' + goal.name, table: def, args: goal.args.map(resolve), next });
        }
        if (active.has(goal.name)) throw new Error('recursive relation: ' + goal.name);
        // An actual can be any term. Its variables refer to the caller, never a same-named formal.
        const inner = new Map(def.params.map((param, i) => [param, resolve(goal.args[i])]));
        active.add(goal.name);
        const entry = build(def.body, inner, next, source + '.' + goal.name);
        active.delete(goal.name);
        return entry;
      }
      case 'both':
        return goal.goals.reduceRight((after, g, i) => build(g, scope, after, source + '.' + i), next);
      case 'either': {
        if (!goal.goals.length) return emit({ kind: 'reject' });
        const targets = goal.goals.map((g, i) => build(g, scope, next, source + '[' + i + ']'));
        return emit({ kind: 'choice', targets });
      }
    }
  }
  const entry = build(body, new Map(names.map((name, i) => [name, outputs[i]])), emit({ kind: 'accept' }), 'query');
  return { entry, nodes, outputs, variables };
}

export function compile(query: Query) {
  return tk.graph('minikanren')
    .node('query', () => query)
    .node('checked', ['query'], lower)
    .node('specialized', ['checked'], specialize);
}
