import { error, type Expr } from './parse.ts';

export interface Resolved {
  readonly root: Expr;
  readonly references: Readonly<Record<number, number>>;
}

export function resolve(root: Expr): Resolved {
  const references: Record<number, number> = {};
  const scope = new Map<string, number>();
  function binding(name: string, id: number, body: Expr) {
    const previous = scope.get(name);
    scope.set(name, id);
    visit(body);
    if (previous === undefined) scope.delete(name);
    else scope.set(name, previous);
  }
  function visit(e: Expr): void {
    switch (e.kind) {
      case 'literal': return;
      case 'var':
        references[e.id] = scope.get(e.name) ?? error(e, 'unbound variable ' + e.name);
        return;
      case 'fun': return binding(e.name, e.id, e.body);
      case 'let':
        if (e.recursive) binding(e.name, e.id, e.rhs);
        else visit(e.rhs);
        return binding(e.name, e.id, e.body);
      case 'fst': case 'snd': return visit(e.pair);
      case 'if': visit(e.test); visit(e.yes); return visit(e.no);
      default: visit(e.left); visit(e.right);
    }
  }
  visit(root);
  return { root, references: Object.freeze(references) };
}
