import { planCalls } from '../calls.ts';
import type { Binding, Expr } from '../core.ts';
import { atomic, verify } from './languages.ts';
import type { Checked } from './languages.ts';
import { rewrite } from './walk.ts';

export function normalizeSequences(input: Checked<'L0'>) {
  return verify('L1', rewrite(input.core, e => {
    if (e.kind !== 'begin') return e;
    const items = e.items.flatMap(x => x.kind === 'begin' ? x.items : [x]);
    return items.length === 1 ? items[0] : { ...e, items };
  }));
}

// A nonrecursive group evaluates each RHS in order. The fresh bindings cannot
// be referenced by any RHS, so wide calls need no extra nesting per argument.
function freeze(values: Expr[], fresh: (at: string) => Binding, finish: (reads: Expr[]) => Expr): Expr {
  if (!values.length) return finish([]);
  const inits = values.map(value => ({ binding: fresh(value.at), value }));
  const body = finish(inits.map(({ binding }) => ({ kind: 'get', at: binding.at, binding })));
  return { kind: 'let', at: values[0].at, recursive: false, inits, body };
}

export function namePredicates(input: Checked<'L1'>) {
  return verify('L2', rewrite(input.core, (e, fresh) =>
    e.kind === 'if' && !atomic(e.test) ? freeze([e.test], fresh, ([test]) => ({ ...e, test })) : e));
}

export function nameOperands(input: Checked<'L2'>) {
  // A temporary read of a known callee looks like an escape to call planning.
  // Only the planner's immutable lambda bindings can safely be reread after the arguments.
  const stable = new Set<Binding>();
  for (const call of planCalls(input.core).targets.keys())
    if (call.operator.kind === 'get') stable.add(call.operator.binding);

  return verify('L3', rewrite(input.core, (e, fresh) => {
    // Even an atomic read can observe a cell that a later operand writes.
    if (e.kind === 'call' && e.operator.kind === 'get' && stable.has(e.operator.binding))
      return freeze(e.args, fresh, args => ({ ...e, args }));
    if (e.kind === 'call') return freeze([e.operator, ...e.args], fresh, ([operator, ...args]) => ({ ...e, operator, args }));
    if (e.kind === 'primitive') return freeze(e.args, fresh, args => ({ ...e, args }));
    return e;
  }));
}
