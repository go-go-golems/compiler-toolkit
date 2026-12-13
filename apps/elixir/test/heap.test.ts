import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { keepGcRoots, verifyMid } from '@go-go-golems/ctk-mid';
import { define, term } from '../src/mid/emit.ts';
import { CONS, EMPTY, PAGE, TUPLE, rootStack } from '../src/mid/layout.ts';
import { integers, integer } from '../src/mid/integers.ts';
import { equality } from '../src/mid/equal.ts';
import { heap } from '../src/mid/heap.ts';

test('precise roots repair shared tails across two forced moves', () => {
  const p = heap({ stress: true });
  p.exportFunction('make', define(p, 'make', 0, c => {
    const tail = c.alloc(CONS, [c.i(7 << 2), c.i(EMPTY)]);
    const pair = c.alloc(TUPLE, [tail, tail]);
    c.ret(c.alloc(TUPLE, [pair, tail]));
  }));
  const program = p.finish();
  const roots = keepGcRoots(program.ir, { mode: 'precise', rootStack, collectors: ['$alloc'] });
  program.ir.apply(verifyMid);
  assert.ok(roots.reloads > 0);
  const instance = instantiate(program);
  const run = (fn: string, ...args: number[]) => instance.invoke(fn, args)[0] as number;
  const result = run('make'), pair = run('$read', result - 1 + 4), tail = run('$read', result - 1 + 8);
  assert.equal(run('$read', pair - 1 + 4), tail);
  assert.equal(run('$read', pair - 1 + 8), tail);
  assert.equal(run('$read', tail - 1 + 4), 7 << 2);
  assert.equal(run('$read', PAGE), -1);
  assert.equal(run('$moves'), 3);
  assert.equal(run('$sp'), 0);
});

test('signed carry, borrow and cancellation across the immediate and limb boundaries', () => {
  const p = heap({ stress: true });
  integers(p);
  equality(p);
  const boundary = 1n << 29n, limb = 1n << 30n;
  const values = [0n, 1n, -1n, boundary - 1n, boundary, -boundary, -boundary - 1n,
    limb - 1n, -limb, limb ** 3n - 1n, 1n - limb ** 3n, limb ** 3n];
  const cases: string[] = [];
  for (const op of ['add', 'sub']) for (const x of values) for (const y of values) {
    const name = op + cases.length;
    cases.push(name);
    p.exportFunction(name, define(p, name, 0, c => {
      const result = term(c.call('$' + op, integer(c, x), integer(c, y)));
      // The result must survive allocation of the independent BigInt oracle.
      const expected = integer(c, op === 'add' ? x + y : x - y);
      c.ret(c.call('$equal', result, expected));
    }));
  }
  const program = p.finish();
  keepGcRoots(program.ir, { mode: 'precise', rootStack, collectors: ['$alloc', '$add', '$sub'] });
  program.ir.apply(verifyMid);
  const instance = instantiate(program);
  for (const name of cases) assert.deepEqual(instance.invoke(name, []), [1], name);
});
