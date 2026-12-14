import type { Binding, Core, Expr } from '../core.ts';

// Lambda nodes only carry a code index. Visit the procedure table independently,
// once per body even when several lambda expressions name the same procedure.
export function rewrite(core: Core, change: (e: Expr, fresh: (at: string) => Binding) => Expr): Core {
  const bindings = core.bindings.slice();
  function body(expr: Expr, owner: number) {
    const fresh = (at: string): Binding => {
      const binding = { id: bindings.length, name: '%tmp', at, owner, cell: false };
      bindings.push(binding);
      return binding;
    };
    const visit = (e: Expr): Expr => change(children(e), fresh);
    function children(e: Expr): Expr {
      switch (e.kind) {
        case 'literal': case 'constant': case 'lambda': case 'get': return e;
        case 'set': return { ...e, value: visit(e.value) };
        case 'let': return { ...e, inits: e.inits.map(i => ({ ...i, value: visit(i.value) })), body: visit(e.body) };
        case 'begin': return { ...e, items: e.items.map(visit) };
        case 'if': return { ...e, test: visit(e.test), yes: visit(e.yes), no: visit(e.no) };
        case 'call': return { ...e, operator: visit(e.operator), args: e.args.map(visit) };
        case 'primitive': return { ...e, args: e.args.map(visit) };
      }
    }
    return visit(expr);
  }
  return { ...core, bindings, main: body(core.main, -1),
    procedures: core.procedures.map(p => ({ ...p, body: body(p.body, p.id) })) };
}
