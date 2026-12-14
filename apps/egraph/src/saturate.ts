import type { Pattern } from '@go-go-golems/compiler-toolkit';
import { EGraph } from './classes.ts';
import type { Classes, Id } from './classes.ts';
import { result } from './expr.ts';
import type { Program, V } from './expr.ts';
import { equations } from './rules.ts';
import type { Equation } from './rules.ts';

type Bound = Id | { literal: number };
type Bindings = Map<string, Bound>;

function bind(env: Bindings, name: string, value: Bound): Bindings | undefined {
  const known = env.get(name);
  if (known === undefined) return new Map(env).set(name, value);
  if (typeof known === 'number') return known === value ? env : undefined;
  return typeof value === 'object' && value.literal === known.literal ? env : undefined;
}

// Match the toolkit's parsed patterns. A variable denotes a class, a bound attribute denotes a number.
function* match(classes: Classes, id: Id, p: Pattern, env: Bindings): Generator<Bindings> {
  if (p.var !== undefined) {
    const next = p.var === '_' ? env : bind(env, p.var, id);
    if (next) yield next;
    return;
  }
  const alias = p.as ? bind(env, p.as, id) : env;
  if (!alias) return;
  for (const n of classes.get(id)!) {
    if (n.op !== p.op) continue;
    if (p.attr && 'lit' in p.attr && p.attr.lit !== n.payload) continue;
    const next = p.attr && 'bind' in p.attr ? bind(alias, p.attr.bind, { literal: n.payload! }) : alias;
    if (!next) continue;
    function* children(i: number, current: Bindings): Generator<Bindings> {
      if (!p.args || i === n.args.length) yield current;
      else for (const m of match(classes, n.args[i], p.args[i], current)) yield* children(i + 1, m);
    }
    yield* children(0, next);
  }
}

type Action = { target: Id; rule: Equation; env: Bindings };

function* search(classes: Classes, rules: readonly Equation[]): Generator<Action> {
  for (const target of classes.keys()) {
    for (const rule of rules) {
      const seen = new Set<string>();
      for (const env of match(classes, target, rule.pattern, new Map())) {
        // Wildcards and op-only patterns may find several witnesses for the same substitution.
        const signature = JSON.stringify([...env]);
        if (seen.has(signature)) continue;
        seen.add(signature);
        yield { target, rule, env };
      }
    }
  }
}

function importExpression(graph: EGraph, input: Program) {
  const sources = new Map<number, Id>();
  function visit(v: V): Id {
    const known = sources.get(v.id!);
    if (known !== undefined) return known;
    const op = v.kind;
    if (op !== 'mul' && op !== 'param' && op !== 'const' && op !== 'twice' && op !== 'shift' && op !== 'add')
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
export type SearchOptions = Budget & { equations?: readonly Equation[] };

/** A match budget rejects the entire unfinished round. */
export function saturate(input: Program, { maxMatches = Infinity, equations: rules = equations }: SearchOptions = {}) {
  const graph = new EGraph();
  const { root, sources } = importExpression(graph, input);
  let classes = graph.rebuild();
  const initialNodes = graph.nodes.length;
  const build = {
    mul: (a: Id, b: Id) => graph.add({ op: 'mul', args: [a, b] }),
    const: (value: number) => graph.add({ op: 'const', payload: value, args: [] }),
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
    for (const action of search(classes, rules)) {
      if (matches >= maxMatches) return finish('limited');
      matches++;
      actions.push(action);
    }
    const before = graph.nodes.length, merged = graph.merges.length;
    const rhs = actions.map(({ rule, env }) => rule.build(name => {
      const v = env.get(name);
      if (typeof v !== 'number') throw new Error(rule.name + ' expected expression binding ' + name);
      return v;
    }, build, name => {
      const v = env.get(name);
      if (typeof v !== 'object') throw new Error(rule.name + ' expected attribute binding ' + name);
      return v.literal;
    }));
    actions.forEach(({ target, rule }, i) => graph.union(target, rhs[i], rule.name));
    classes = graph.rebuild();
    rounds++;
    if (graph.nodes.length === before && graph.merges.length === merged) return finish('saturated');
  }
}

export type Search = ReturnType<typeof saturate>;
