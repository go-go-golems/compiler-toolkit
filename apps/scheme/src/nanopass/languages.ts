import type { Binding, Core, Expr } from '../core.ts';

export type Language = 'L0' | 'L1' | 'L2' | 'L3';
const checked = Symbol('verified Scheme Core');
export interface Checked<S extends Language> {
  readonly [checked]: S;
  readonly core: Core;
  readonly expressions: number;
}

export function atomic(e: Expr) {
  return e.kind === 'get' || e.kind === 'literal' || e.kind === 'constant';
}

// Check each expression occurrence, including all initializer and procedure bodies.
// The visit count is also the size of the language instance as a tree.
export function verify<S extends Language>(stage: S, core: Core): Checked<S> {
  let expressions = 0;
  const roots = new Set(core.usedPrimitives.has('%capture') && core.main.kind === 'let' && core.main.recursive
    ? core.main.inits.map(i => i.binding) : []);
  const fail = (at: string, why: string): never => { throw new Error(stage + ' ' + why + ' at ' + at); };
  function canonical(b: Binding, at: string) {
    if (core.bindings[b.id] !== b) fail(at, 'noncanonical binding ' + b.name);
  }
  function body(e: Expr, owner: number, scope: Set<Binding>) {
    function use(b: Binding, at: string) {
      canonical(b, at);
      if (!scope.has(b) && !(owner !== -1 && roots.has(b))) fail(at, 'out of scope ' + b.name);
    }
    function bind(b: Binding) {
      canonical(b, b.at);
      if (b.owner !== owner || scope.has(b)) fail(b.at, 'invalid declaration ' + b.name);
      scope.add(b);
    }
    function visit(e: Expr): void {
      expressions++;
      switch (e.kind) {
        case 'literal': case 'constant': return;
        case 'get': return use(e.binding, e.at);
        case 'set':
          use(e.binding, e.at);
          if (!e.binding.cell) fail(e.at, 'assignment to unboxed binding ' + e.binding.name);
          return visit(e.value);
        case 'lambda': {
          const fn = core.procedures[e.code];
          if (!fn || fn.id !== e.code) fail(e.at, 'unknown procedure ' + e.code);
          for (const b of fn.free) use(b, e.at);
          return;
        }
        case 'let':
          if (e.recursive) for (const i of e.inits) bind(i.binding);
          for (const i of e.inits) {
            visit(i.value);
            if (!e.recursive) bind(i.binding);
          }
          visit(e.body);
          for (const i of e.inits) scope.delete(i.binding);
          return;
        case 'begin':
          if (!e.items.length) fail(e.at, 'empty begin');
          if (stage !== 'L0' && (e.items.length === 1 || e.items.some(x => x.kind === 'begin')))
            fail(e.at, 'expected flat sequence');
          return e.items.forEach(visit);
        case 'if':
          if ((stage === 'L2' || stage === 'L3') && !atomic(e.test)) fail(e.test.at, 'expected atomic test');
          visit(e.test);
          visit(e.yes);
          return visit(e.no);
        case 'call': case 'primitive':
          if (e.kind === 'call') {
            if (stage === 'L3' && !atomic(e.operator)) fail(e.operator.at, 'expected atomic operator');
            visit(e.operator);
          }
          for (const arg of e.args) {
            if (stage === 'L3' && !atomic(arg)) fail(arg.at, 'expected atomic operand');
            visit(arg);
          }
          return;
      }
    }
    if (owner !== -1) {
      const fn = core.procedures[owner];
      for (const b of fn.free) canonical(b, fn.at);
      for (const b of fn.params) bind(b);
      if (fn.rest) bind(fn.rest);
    }
    visit(e);
  }
  body(core.main, -1, new Set());
  core.procedures.forEach((fn, id) => {
    if (fn.id !== id) fail(fn.at, 'misnumbered procedure ' + id);
    body(fn.body, id, new Set(fn.free));
  });
  return { [checked]: stage, core, expressions };
}
