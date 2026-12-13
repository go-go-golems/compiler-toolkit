import type { Expr, Row } from './ast.ts';

// A match introduces local bindings after its RHS. Within a sibling group
// each argument sees the incoming scope, then later forms see all its writes.
export function freeNames(rows: Row[]): string[] {
  const free = new Set<string>();

  function bind(p: Expr, bound: Set<string>) {
    if (p.kind === 'var') bound.add(p.name);
    if (p.kind === 'tuple') for (const item of p.items) bind(item, bound);
    if (p.kind === 'cons') { bind(p.head, bound); bind(p.tail, bound); }
  }

  function clauses(rows: Row[], outer: Set<string>) {
    for (const row of rows) {
      const scope = new Set(outer);
      for (const pattern of row.patterns) bind(pattern, scope);
      if (row.guard) visit(row.guard, scope);
      for (const form of row.body) visit(form, scope);
    }
  }

  function siblings(items: Expr[], bound: Set<string>) {
    const incoming = new Set(bound);
    for (const item of items) {
      const scope = new Set(incoming);
      visit(item, scope);
      for (const name of scope) bound.add(name);
    }
  }

  function visit(e: Expr, bound: Set<string>) {
    switch (e.kind) {
      case 'var':
        if (!bound.has(e.name)) free.add(e.name);
        return;
      case 'tuple': return siblings(e.items, bound);
      case 'cons': return siblings([e.head, e.tail], bound);
      case 'apply': return siblings([e.callee, ...e.args], bound);
      case 'fn': return clauses(e.clauses, bound);
      case 'case':
        visit(e.value, bound);
        return clauses(e.clauses, bound);
      case 'call':
        if (e.name !== '=' || e.args.length !== 2) return siblings(e.args, bound);
        visit(e.args[1], bound);
        return bind(e.args[0], bound);
    }
  }

  clauses(rows, new Set());
  return [...free];
}
