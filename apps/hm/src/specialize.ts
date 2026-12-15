import type { Core } from './core.ts';
import { error, type Expr } from './parse.ts';
import { display, equal, free, int, replace, Solver, type Type } from './types.ts';

// Runtime bindings are allocated once per specialization. The same source ID
// can have several physical slots at different instantiations.
export type Term = { source: number; type: Type } & (
  | { kind: 'literal'; value: number | boolean }
  | { kind: 'load'; slot: number }
  | { kind: 'closure'; code: number }
  | { kind: 'let'; slot: number; rhs: Term; body: Term }
  | { kind: 'if'; test: Term; yes: Term; no: Term }
  | { kind: 'fst' | 'snd'; pair: Term }
  | { kind: 'call' | '+' | '==' | 'pair'; left: Term; right: Term }
);

export interface FunctionBody {
  id: number;
  source: number;
  name: string;
  parameter: number;
  self?: number;
  type: Type;
  body: Term;
}

type Locals = Map<number, (type: Type) => number>;
type Close = (type: Type) => Type;

export function specialize(core: Core, entry: Type | undefined) {
  const request = entry ?? core.result.type;
  if (free(request).size) error(core.root, 'choose a concrete entry type');
  const solver = new Solver();
  solver.unify(core.result.type, request, core.root, 'entry type');
  const close: Close = t => replace(solver.apply(t), () => int);
  const functions: FunctionBody[] = [];
  const uniform = new Set<number>();
  const work = { requests: 0, hits: 0, emitted: 0 };
  let nextSlot = 0;

  function lambda(e: Expr & { kind: 'fun' }, scope: Locals, concrete: Close, name: string, self?: number): Term {
    const type = concrete(core.types[e.id]);
    const parameter = nextSlot++, code = functions.length++;
    const nested = new Map(scope).set(e.id, () => parameter);
    const body = visit(e.body, nested, concrete);
    if (type.kind !== 'arrow' || !equal(type.right, body.type)) error(e, 'invalid function instance');
    functions[code] = { id: code, source: e.id, name, parameter, self, type, body };
    return { kind: 'closure', source: e.id, type, code };
  }

  function visit(e: Expr, scope: Locals, concrete: Close): Term {
    const type = concrete(core.types[e.id]);
    const at = { source: e.id, type };
    switch (e.kind) {
      case 'literal': return { ...at, kind: e.kind, value: e.value };
      case 'var': {
        const u = core.uses[e.id];
        return { ...at, kind: 'load', slot: scope.get(u.binder)!(type) };
      }
      case 'fun': return lambda(e, scope, concrete, '<lambda>');
      case 'let': {
        const rhs = e.rhs;
        const scheme = core.definitions[e.id];
        if (rhs.kind !== 'fun') {
          // Evaluate the initializer once, even when the result is unused.
          // The VM has a uniform value representation at all its typed uses.
          if (scheme.variables.length) uniform.add(e.id);
          const slot = nextSlot++;
          return { ...at, kind: 'let', slot, rhs: visit(rhs, scope, concrete),
            body: visit(e.body, new Map(scope).set(e.id, () => slot), concrete) };
        }
        // The lexical cache lives with this binder inside this particular
        // enclosing instance. The full ground type determines its arguments.
        const versions = new Map<string, number>();
        const bindings: { slot: number; rhs: Term }[] = [];
        const nested = new Map(scope);
        nested.set(e.id, requested => {
          work.requests++;
          const key = display(requested);
          const known = versions.get(key);
          if (known !== undefined) { work.hits++; return known; }
          const slot = nextSlot++;
          versions.set(key, slot); // reserve before visiting recursive uses
          const subst = new Solver();
          subst.unify(scheme.type, requested, rhs, 'specialization of ' + e.name);
          const bind: Close = t => concrete(subst.apply(t));
          const value = lambda(rhs, nested, bind, e.name, e.recursive ? slot : undefined);
          if (!equal(value.type,requested)) error(e, 'invalid instance of ' + e.name);
          bindings.push({ slot, rhs: value });
          work.emitted++;
          return slot;
        });
        let body = visit(e.body,nested,concrete);
        for (const binding of bindings) body = { ...at, kind: 'let', ...binding, body };
        return body;
      }
      case 'fst': case 'snd': return { ...at, kind: e.kind, pair: visit(e.pair,scope,concrete) };
      case 'if': return { ...at, kind: 'if', test: visit(e.test,scope,concrete),
        yes: visit(e.yes,scope,concrete), no: visit(e.no,scope,concrete) };
      default: return { ...at, kind: e.kind, left: visit(e.left,scope,concrete), right: visit(e.right,scope,concrete) };
    }
  }
  const root = visit(core.root,new Map(),close);
  for (const fn of functions) if (!fn || free(fn.type).size) throw Error('incomplete instance');
  return { root, functions, uniform: [...uniform], work };
}

export type Instances = ReturnType<typeof specialize>;
