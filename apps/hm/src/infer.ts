import type { Expr } from './parse.ts';
import type { Resolved } from './resolve.ts';
import { arrow, bool, free, instance, int, mono, pair, Solver, type Scheme, type Type } from './types.ts';

export function infer(program: Resolved) {
  const solver = new Solver();
  const environment = new Map<number, Scheme>();
  const types: Type[] = [];
  const witnesses: Record<number, Type[]> = {};
  const recursive = new Set<number>();
  const selfUses: number[] = [];
  const bindings: Record<number, Scheme> = {};

  function generalize(t: Type): Scheme {
    const type = solver.apply(t);
    const variables = free(type);
    for (const scheme of environment.values()) {
      for (const id of free(solver.apply(scheme.type)))
        if (!scheme.variables.includes(id)) variables.delete(id);
    }
    return { variables: [...variables], type };
  }

  function scoped(id: number, scheme: Scheme, body: Expr): Type {
    bindings[id] = scheme;
    environment.set(id, scheme);
    const result = visit(body);
    environment.delete(id);
    return result;
  }

  function visit(e: Expr): Type {
    return types[e.id] = synthesize(e);
  }
  function synthesize(e: Expr): Type {
    switch (e.kind) {
      case 'literal': return typeof e.value === 'boolean' ? bool : int;
      case 'var': {
        const binder = program.references[e.id];
        if (recursive.has(binder)) selfUses.push(e.id);
        const s = environment.get(binder)!;
        const args = s.variables.map(() => solver.fresh());
        witnesses[e.id] = args;
        return instance(s, args);
      }
      case 'fun': {
        const parameter = solver.fresh();
        return arrow(parameter, scoped(e.id, mono(parameter), e.body));
      }
      case 'let': {
        let type: Type;
        if (e.recursive) {
          const self = solver.fresh();
          recursive.add(e.id);
          type = scoped(e.id, mono(self), e.rhs);
          recursive.delete(e.id);
          solver.unify(self, type, e.rhs, 'recursive definition of ' + e.name);
        } else type = visit(e.rhs);
        return scoped(e.id, generalize(type), e.body);
      }
      case 'pair': return pair(visit(e.left), visit(e.right));
      case 'fst': case 'snd': {
        const a = solver.fresh(), b = solver.fresh();
        solver.unify(visit(e.pair), pair(a,b), e.pair, e.kind);
        return e.kind === 'fst' ? a : b;
      }
      case 'call': {
        const fn = visit(e.left), arg = visit(e.right), result = solver.fresh();
        const reason = 'application of [' + e.left.start + ',' + e.left.end + ') to [' + e.right.start + ',' + e.right.end + ')';
        solver.unify(fn, arrow(arg,result), e, reason);
        return result;
      }
      case 'if': {
        solver.unify(visit(e.test), bool, e.test, 'condition');
        const yes = visit(e.yes);
        solver.unify(yes, visit(e.no), e, 'branches');
        return yes;
      }
      case '+': case '==':
        solver.unify(visit(e.left), int, e.left, e.kind);
        solver.unify(visit(e.right), int, e.right, e.kind);
        return e.kind === '+' ? int : bool;
    }
  }

  const result = generalize(visit(program.root));
  const solved = types.map(t => solver.apply(t));
  for (const args of Object.values(witnesses)) {
    for (const [i,t] of args.entries()) args[i] = solver.apply(t);
  }
  for (const key of Object.keys(bindings)) {
    const s = bindings[+key];
    bindings[+key] = { variables: s.variables, type: solver.apply(s.type) };
  }
  return { ...program, types: solved, witnesses, selfUses, schemes: { result, bindings }, work: solver.work };
}

export type Inferred = ReturnType<typeof infer>;
