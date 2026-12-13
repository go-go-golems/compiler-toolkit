import { tk } from '@go-go-golems/compiler-toolkit';
import { cons, equal, tuple } from './terms.ts';
import type { Term } from './terms.ts';

function fail(category: string, message: string): never {
  const e = Error(message);
  e.name = category;
  throw e;
}
function number(x: Term): bigint {
  if (typeof x === 'bigint') return x;
  return fail('ArithmeticError', 'bad argument in arithmetic expression');
}

// Shape tests yield host predicates. Only source-level values cross a call edge.
export const Ex = tk.ir('ex')
  .use(tk.frag.edges)
  .op('integer', { attrs: { digits: 'str' }, eval: (_, { digits }) => BigInt(digits) })
  .op('atom', { attrs: { text: 'str' }, eval: (_, { text }) => text })
  .op('empty', { eval: () => null })
  .op('tuple', { args: '*', eval: xs => tuple(...xs) })
  .op('cons', { args: 2, eval: ([h, t]) => cons(h, t) })
  .op('add', { args: 2, effect: 'call', eval: ([x, y]) => number(x) + number(y) })
  .op('sub', { args: 2, effect: 'call', eval: ([x, y]) => number(x) - number(y) })
  .op('is_atom', { args: 1, eval: ([x]) => typeof x === 'string' })
  .op('is_integer', { args: 1, eval: ([x]) => typeof x === 'bigint' })
  .op('is_cons', { args: 1, eval: ([x]) => x !== null && typeof x === 'object' && 'head' in x })
  .op('is_tuple', { args: 1, attrs: { size: 'i32' }, eval: ([x], { size }) => x?.items?.length === size })
  .op('item', { args: 1, attrs: { field: 'i32' }, eval: ([x], { field }) => x.items[field] })
  .op('head', { args: 1, eval: ([x]) => x.head })
  .op('tail', { args: 1, eval: ([x]) => x.tail })
  .op('equal', { args: 2, eval: ([x, y]) => equal(x, y) })
  .op('boolean_atom', { args: 1, eval: ([ok]) => ok ? 'true' : 'false' })
  .op('closure', { args: '*', attrs: { callee: 'str', arity: 'i32' },
    eval: (xs, { callee, arity }, ctx) => Object.freeze({ call: ctx.call, callee, arity, captures: Object.freeze([...xs]) }) })
  .op('apply', { args: '*', effect: 'call', eval: ([f, ...xs]) => {
    if (!f || typeof f !== 'object' || !('captures' in f)) return fail('BadFunctionError', 'expected a function');
    if (f.arity !== xs.length) return fail('BadArityError', 'wrong number of arguments');
    return f.call(f.callee, [...f.captures, ...xs]);
  } })
  .op('call', { args: '*', attrs: { callee: 'str' }, effect: 'call', eval: (xs, { callee }, ctx) => ctx.call(callee, xs) })
  .op('fail', { attrs: { category: 'str', message: 'str' }, effect: 'call', eval: (_, a) => fail(a.category, a.message) });
