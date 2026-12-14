import type { Pattern } from '@go-go-golems/compiler-toolkit';
import { EGraph } from './classes.ts';
import type { Classes, Id } from './classes.ts';
import { result } from './expr.ts';
import type { Program, V } from './expr.ts';
import { equations } from './rules.ts';

type Bindings = Map<string, Id>;

// The three parsed toolkit patterns use variables, operator applications and literal attributes.
// Every child variable binds a representative, so equality means same class, not same CTK value.
function* match(classes: Classes, id: Id, p: Pattern, env: Bindings): Generator<Bindings> {
  if (p.var !== undefined) {
    if (!env.has(p.var)) yield new Map(env).set(p.var, id);
    else if (env.get(p.var) === id) yield env;
    return;
  }
  for (const n of classes.get(id)!) {
    if (n.op !== p.op) continue;
    if (p.attr && (!('lit' in p.attr) || p.attr.lit !== n.payload)) continue;
    function* children(i: number, current: Bindings): Generator<Bindings> {
      if (i === n.args.length) yield current;
      else for (const next of match(classes, n.args[i], p.args![i], current)) yield* children(i + 1, next);
    }
    yield* children(0, env);
  }
}

type Action = { target: Id; rule: typeof equations[number]; env: Bindings };

function* search(classes: Classes): Generator<Action> {
  for (const target of classes.keys()) {
    for (const rule of equations) {
      for (const env of match(classes, target, rule.pattern, new Map())) yield { target, rule, env };
    }
  }
}

function importExpression(graph: EGraph, input: Program) {
  const sources = new Map<number, Id>();
  function visit(v: V): Id {
    const known = sources.get(v.id!);
    if (known !== undefined) return known;
    const op = v.kind;
    if (op !== 'param' && op !== 'const' && op !== 'twice' && op !== 'shift' && op !== 'add')
      throw new Error('unsupported expression ' + op);
    const payload = op === 'param' ? v.attrs.index : op === 'const' ? v.attrs.value : undefined;
    const id = graph.add({ op, payload, args: v.args.map(visit) });
    sources.set(v.id!, id);
    return id;
  }
  const root = visit(result(input));
  return { root, sources };
}

export type Budget = { maxMatches?: number };

/** One match constructs at most two nodes. A budget rejects the entire unfinished round. */
export function saturate(input: Program, { maxMatches = Infinity }: Budget = {}) {
  const graph = new EGraph();
  const { root, sources } = importExpression(graph, input);
  let classes = graph.rebuild();
  const initialNodes = graph.nodes.length;
  const build = {
    add: (a: Id, b: Id) => graph.add({ op: 'add', args: [a, b] }),
    twice: (x: Id) => graph.add({ op: 'twice', args: [x] }),
    shift: (x: Id) => graph.add({ op: 'shift', args: [x] }),
  };
  let rounds = 0, matches = 0;
  function finish(stop: 'limited' | 'saturated') {
    return {
      root: graph.find(root), classes, nodes: graph.nodes, sources, merges: graph.merges,
      stats: {
        stop, rounds, matches, initialNodes, nodes: graph.nodes.length,
        classes: classes.size, merges: graph.merges.length,
      },
    };
  }
  for (;;) {
    const actions: Action[] = [];
    for (const action of search(classes)) {
      if (matches >= maxMatches) return finish('limited');
      matches++;
      // Each canonical member occurs once. These linear patterns bind every variable,
      // so each (rule, root, substitution) is generated once in a round.
      actions.push(action);
    }
    const before = graph.nodes.length, merged = graph.merges.length;
    const rhs = actions.map(({ rule, env }) => rule.build(name => env.get(name)!, build));
    actions.forEach(({ target, rule }, i) => graph.union(target, rhs[i], rule.name));
    classes = graph.rebuild();
    rounds++;
    if (graph.nodes.length === before && graph.merges.length === merged) return finish('saturated');
  }
}

export type Search = ReturnType<typeof saturate>;
