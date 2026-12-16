import type { Binding, Context, CoreProgram, Expr, Init, Optional } from './core.ts';

function requireCore(condition: boolean, reason: string): asserts condition {
  if (!condition) throw new Error('Common Lisp Core: ' + reason);
}

/** Compute closure layouts from lexical uses. Rebuild metadata without editing
 * the resolved stage. One traversal checks binding scope and value demand. */
export function analyze(input: CoreProgram): CoreProgram {
  return check(input, false, Infinity);
}

function check(input: CoreProgram, verify: boolean, depthLimit: number): CoreProgram {
  let depth = 0;
  const bindings = input.bindings.map(b => ({ ...b, assigned: false, captured: false }));
  const lambdas = input.lambdas.map(f => ({ ...f, captures: [] as number[] }));
  const visited = new Set<number>();
  const declared = new Set<number>();
  const visible = new Set<number>();
  const tagCounts = new Map<number, number>();

  // Lexical identities are unique across a compilation. Scope exit therefore
  // removes IDs and never has to restore a previous mapping by name.
  function nested(body: () => void) {
    const mark = stack.length;
    body();
    while (stack.length > mark) visible.delete(stack.pop()!);
  }
  const stack: number[] = [];

  function visit(owner: number) {
    const fn = lambdas[owner];
    requireCore(!!fn && !visited.has(owner), 'invalid or repeated lambda ' + owner);
    visited.add(owner);
    const captures = new Set<number>();

    function declare(id: number, kind?: Binding['kind']) {
      const b = bindings[id];
      requireCore(b?.owner === owner && !declared.has(id), 'invalid declaration ' + id);
      requireCore(kind ? b.kind === kind : b.kind === 'lexical' || b.kind === 'special', 'invalid binder kind ' + id);
      declared.add(id);
      visible.add(id);
      stack.push(id);
    }
    function use(id: number) {
      const b = bindings[id];
      requireCore(visible.has(id) && b.kind !== 'special', 'binding out of scope ' + id);
      if (b.owner !== owner) {
        captures.add(id);
        b.captured = true;
      }
      return b;
    }
    function parameter(x: Optional) {
      walk(x.init, 'one');
      declare(x.id);
      if (x.supplied !== undefined) declare(x.supplied);
    }
    function localBinding(x: Init) {
      declare(x.id, bindings[x.id]?.kind === 'function' ? 'function' : undefined);
    }

    function walk(e: Expr, demand: Context): void {
      // A flat lambda table can still describe a deeply nested tree.
      requireCore(++depth <= depthLimit, 'expression nesting limit exceeded');
      expression(e, demand);
      depth--;
    }
    function expression(e: Expr, demand: Context): void {
      requireCore(e.context === demand, 'wrong value context for ' + e.tag);
      switch (e.tag) {
        case 'literal': case 'global': case 'function': return;
        case 'read':
          requireCore(use(e.id).kind !== 'exit', 'read of control target');
          return;
        case 'set':
          if (typeof e.target === 'number') {
            const b = use(e.target);
            requireCore(b.kind === 'lexical', 'invalid lexical assignment');
            b.assigned = true;
          }
          return walk(e.value, 'one');
        case 'if':
          walk(e.test, 'one');
          walk(e.then, demand);
          return walk(e.else, demand);
        case 'seq':
          requireCore(e.forms.length > 0, 'empty sequence');
          return e.forms.forEach((x, i) => walk(x, i + 1 === e.forms.length ? demand : 'discard'));
        case 'let':
          return nested(() => {
            requireCore(!(e.recursive && e.sequential), 'incompatible binding orders');
            if (e.recursive) {
              for (const x of e.bindings) {
                requireCore(x.init.tag === 'lambda', 'expected a recursive function');
                declare(x.id, 'function');
              }
            }
            for (const x of e.bindings) {
              walk(x.init, 'one');
              if (e.sequential) declare(x.id);
            }
            if (!e.recursive && !e.sequential) e.bindings.forEach(localBinding);
            walk(e.body, demand);
          });
        case 'lambda': case 'defun':
          visit(e.id);
          // A child may need a grandparent slot unused by its immediate
          // creator. The creator then needs to receive it from its parent.
          for (const id of lambdas[e.id].captures) use(id);
          return;
        case 'call': case 'mvCall':
          walk(e.fn, 'one');
          return e.args.forEach(x => walk(x, e.tag === 'call' ? 'one' : 'all'));
        case 'specialDef':
          if (e.init) walk(e.init, 'one');
          return;
        case 'values': return e.args.forEach(x => walk(x, 'one'));
        case 'progv':
          walk(e.names, 'one');
          walk(e.values, 'one');
          return walk(e.body, demand);
        case 'mvBind':
          walk(e.value, 'all');
          return nested(() => {
            for (const id of e.ids) declare(id);
            walk(e.body, demand);
          });
        case 'mvProg1':
          requireCore(e.value.context !== 'discard', 'missing saved value');
          walk(e.value, e.value.context);
          return walk(e.body, 'discard');
        case 'block': case 'tagbody':
          return nested(() => {
            declare(e.id, 'exit');
            if (e.tag === 'block') return walk(e.body, demand);
            tagCounts.set(e.id, e.forms.length);
            e.forms.forEach(x => walk(x, 'discard'));
          });
        case 'return':
          requireCore(use(e.id).kind === 'exit' && !tagCounts.has(e.id), 'invalid block');
          return walk(e.value, 'all');
        case 'go':
          requireCore(use(e.id).kind === 'exit' && Number.isInteger(e.index)
            && e.index >= 0 && e.index <= tagCounts.get(e.id)!, 'invalid tagbody destination');
          return;
        case 'catch': case 'throw':
          walk(e.key, 'one');
          return e.tag === 'catch' ? walk(e.body, demand) : walk(e.value, 'all');
        case 'protect':
          walk(e.value, 'all');
          return walk(e.cleanup, 'discard');
      }
    }

    nested(() => {
      const p = fn.params;
      if (owner === 0) requireCore(!p.required.length && !p.optional.length && p.rest === undefined &&
        !p.keys && !p.aux.length, 'entry lambda must take no arguments');
      for (const id of p.required) declare(id);
      p.optional.forEach(parameter);
      if (p.rest !== undefined) declare(p.rest);
      p.keys?.forEach(parameter);
      p.aux.forEach(parameter);
      walk(fn.body, 'all');
    });
    fn.captures = [...captures].sort((a, b) => a - b);
    if (verify) {
      // Check before propagating to the parent. A forged program with no
      // capture entries must not generate a quadratic plan before rejection.
      const actual = input.lambdas[owner].captures;
      requireCore(fn.captures.length === actual.length && fn.captures.every((x, i) => actual[i] === x),
        'stale capture plan ' + owner);
    }
  }

  visit(0);
  requireCore(visited.size === lambdas.length && declared.size === bindings.length, 'unreachable Core entries');
  return { bindings, lambdas };
}

/** Recheck a transformed Core program, including its cached analysis facts. */
export function verifyCore(program: CoreProgram, depthLimit = Infinity): void {
  const expected = check(program, true, depthLimit);
  expected.bindings.forEach((b, id) => {
    const actual = program.bindings[id];
    requireCore(b.captured === actual.captured && b.assigned === actual.assigned, 'stale binding facts ' + id);
  });
}
