import { error, type Expr } from './parse.ts';
import type { Inferred } from './infer.ts';
import { arrow, bool, equal, instance, int, pair, type Scheme, type Type } from './types.ts';

// The syntax tree supplies term structure. These indexed decorations add explicit
// type abstractions at lets and explicit arguments at every variable reference.
export interface Core {
  readonly root: Expr;
  readonly result: Scheme;
  readonly types: readonly Type[];
  readonly definitions: Readonly<Record<number, Scheme>>;
  readonly uses: Readonly<Record<number, { binder: number; arguments: readonly Type[]; self: boolean }>>;
}

export function elaborate(p: Inferred): Core {
  const uses: Record<number, Core['uses'][number]> = {};
  const recursive = new Set(p.selfUses);
  for (const [node,args] of Object.entries(p.witnesses)) {
    const binder = p.references[+node];
    // Within a recursive initializer the placeholder is monomorphic. Reinstate
    // the definition's own type parameters when it is generalized on exit.
    const variables = p.schemes.bindings[binder].variables;
    const self = recursive.has(+node);
    const applied = self ? variables.map(id => ({ kind: 'variable' as const, id })) : args;
    uses[+node] = { binder, arguments: applied, self };
  }
  const core = { root: p.root, types: p.types, result: p.schemes.result, definitions: p.schemes.bindings, uses };
  verify(core);
  return core;
}

// Check the solved equations structurally, without consulting the inference solver.
export function verify(c: Core) {
  const scope = new Map<number, boolean>();
  function expect(at: Expr, a: Type, b: Type) {
    if (!equal(a,b)) error(at, 'invalid Core type for ' + at.kind);
  }
  function visit(e: Expr): Type {
    const t = c.types[e.id];
    switch (e.kind) {
      case 'literal': expect(e,t,typeof e.value === 'boolean' ? bool : int); break;
      case 'var': {
        const use = c.uses[e.id], s = c.definitions[use.binder];
        if (!scope.has(use.binder)) error(e, 'out of scope Core reference');
        if (scope.get(use.binder)) expect(e,t,s.type);
        expect(e,t,instance(s,use.arguments));
        break;
      }
      case 'let': {
        if (e.recursive) scope.set(e.id,true);
        expect(e.rhs,visit(e.rhs),c.definitions[e.id].type);
        scope.set(e.id,false);
        expect(e,t,visit(e.body));
        scope.delete(e.id);
        break;
      }
      case 'fun': {
        scope.set(e.id,false);
        expect(e,t,arrow(c.definitions[e.id].type,visit(e.body)));
        scope.delete(e.id);
        break;
      }
      case 'if':
        expect(e.test,visit(e.test),bool);
        expect(e,t,visit(e.yes));
        expect(e,t,visit(e.no));
        break;
      case 'fst': case 'snd': {
        const p = visit(e.pair);
        if (p.kind !== 'pair') error(e,'invalid Core projection');
        expect(e,t,e.kind === 'fst' ? p.left : p.right);
        break;
      }
      case 'pair': expect(e,t,pair(visit(e.left), visit(e.right))); break;
      case 'call': expect(e,visit(e.left),arrow(visit(e.right),t)); break;
      case '==': case '+':
        expect(e.left,visit(e.left),int);
        expect(e.right,visit(e.right),int);
        expect(e,t,e.kind === '==' ? bool : int);
        break;
    }
    return t;
  }
  expect(c.root,visit(c.root),c.result.type);
}
