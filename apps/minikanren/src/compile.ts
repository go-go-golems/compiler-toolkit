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

interface Rule { params: string[]; body: Goal }
export type Relation = Rule | Table;
export interface Query { names: string[]; body: Goal; relations?: ReadonlyMap<string, Relation> }

export type Instruction =
  | { kind: 'unify'; source: string; left: Value; right: Value; next: number; proof?: Proof }
  | { kind: 'scan'; source: string; table: Table; args: Value[]; next: number; proof?: 'right'; index?: Index }
  | { kind: 'choice'; targets: number[] }
  | { kind: 'call'; name: string; args: Value[]; next: number }
  | { kind: 'accept' | 'reject' | 'return' };

// Static slots [first, end) start with the formals, followed by fresh locals.
export interface Procedure { entry: number; first: number; end: number }
export interface Plan {
  entry: number;
  nodes: Instruction[];
  outputs: Value[];
  variables: number;
  procedures: ReadonlyMap<string, Procedure>;
}

// Table calls cannot form cycles. Only traverse rules reached from the query.
function recursiveRules(body: Goal, relations?: Query['relations']) {
  const rules = new Map<string, Rule>();
  function callees(goal: Goal, names: string[] = []) {
    if (goal.kind === 'call') {
      const def = relations?.get(goal.name);
      if (def && 'body' in def) {
        names.push(goal.name);
        rules.set(goal.name, def);
      }
    } else if (goal.kind === 'fresh') callees(goal.body, names);
    else if ('goals' in goal) for (const g of goal.goals) callees(g, names);
    return names;
  }

  callees(body);
  const calls = new Map<string, string[]>();
  // Iterating the map also visits definitions discovered in a callee.
  for (const [name, def] of rules) calls.set(name, callees(def.body));
  const nodes = [...rules.keys()];
  const cyclic = new Map<string, Rule>();
  if (nodes.length) {
    const view = tk.view.graph({ nodes, entry: nodes[0], succ: name => calls.get(name)! });
    for (const component of tk.std.scc(view)) {
      for (const name of component) {
        if (component.length > 1 || calls.get(name)!.includes(name)) cyclic.set(name, rules.get(name)!);
      }
    }
  }
  return cyclic;
}

// A goal is compiled with the instruction to execute on success. Each arm of a
// choice shares that instruction, so its incoming edges form an implicit join.
function lower({ names, body, relations }: Query): Plan {
  const nodes: Instruction[] = [];
  const emit = (node: Instruction) => nodes.push(node) - 1;
  let variables = 0;
  const allocate = (): Value => ({ variable: variables++ });
  const outputs = names.map(allocate);
  const cyclic = recursiveRules(body, relations);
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
        if (cyclic.has(goal.name)) {
          return emit({ kind: 'call', name: goal.name, args: goal.args.map(resolve), next });
        }
        // Acyclic calls retain per-call-site specialization.
        const inner = new Map(def.params.map((param, i) => [param, resolve(goal.args[i])]));
        return build(def.body, inner, next, source + '.' + goal.name);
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
  const procedures = new Map<string, Procedure>();
  for (const [name, def] of cyclic) {
    const first = variables;
    const formals = new Map(def.params.map(p => [p, allocate()]));
    const pc = build(def.body, formals, emit({ kind: 'return' }), name);
    procedures.set(name, { entry: pc, first, end: variables });
  }
  return { entry, nodes, outputs, variables, procedures };
}

export function compile(query: Query) {
  const graph = tk.graph('minikanren')
    .doc({ summary: 'Compile relational goals into reusable plans for bounded or exhaustive search.' })
    .node('query', () => query)
    .node('checked', ['query'], lower)
    .node('specialized', ['checked'], specialize);
  graph.stages().get('query').doc({ summary: 'Name the outputs, relation definitions and goal to solve.' });
  graph.stages().get('checked').output('Checked plan').doc({
    summary: 'Resolve names, expand acyclic calls and compile recursive procedures with occurs checks.',
    examples: ["run(graph.get('checked'), { limit: 1 })"],
  });
  graph.stages().get('specialized').output('Specialized plan').doc({
    summary: 'Use proven ground terms to select table indexes and omit redundant occurs checks.',
    detail: 'Inspect visits for analysis work. Each run reports its own search work.',
    examples: ["run(graph.get('specialized'), { maxSteps })"],
  });
  return graph;
}
