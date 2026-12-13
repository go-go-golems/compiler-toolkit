import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { define, term } from './emit.ts';
import type { Emit } from './emit.ts';
import { BASE, BITS, G, MAX, MIN, NEG, POS, SHIFT, digits, failure } from './layout.ts';

export function integer(c: Emit, n: bigint): V {
  if (n >= MIN && n <= MAX) return c.i(Number(n) << 2);
  return c.alloc(n < 0n ? NEG : POS, digits(n).map(d => c.i(d)));
}

// A single immediate is a signed 30-bit integer. Larger magnitudes are
// canonical little-endian base-2^30 digits. A digit sum plus carry fits i32.
export function integers(p: ProgramBuilder) {
  define(p, '$integer', 1, (c, x) => {
    const b = c.b;
    c.returnIf(b['i32.eqz'](c.tag(x)), c.i(1));
    c.returnIf(b['i32.ne'](c.tag(x), c.i(1)), c.i(0));
    const k = c.kind(c.load(c.ptr(x)));
    c.ret(b['i32.or'](b['i32.eq'](k, c.i(NEG)), b['i32.eq'](k, c.i(POS))));
  });
  define(p, '$negative', 1, (c, x) => {
    c.returnIf(c.b['i32.eqz'](c.tag(x)), c.b['i32.lt_s'](x, c.i(0)));
    c.ret(c.b['i32.eq'](c.kind(c.load(c.ptr(x))), c.i(NEG)));
  });
  define(p, '$size', 1, (c, x) => {
    c.returnIf(c.b['i32.eqz'](c.tag(x)), c.i(1));
    c.ret(c.length(c.load(c.ptr(x))));
  });
  define(p, '$digit', 2, (c, x, i) => {
    const b = c.b;
    const small = b['i32.shr_s'](x, c.i(2));
    const magnitude = b.select(b['i32.sub'](c.i(0), small), small, b['i32.lt_s'](small, c.i(0)));
    c.returnIf(b['i32.eqz'](c.tag(x)), b.select(c.i(0), magnitude, i));
    const ptr = c.ptr(x);
    c.returnIf(b['i32.ge_u'](i, c.length(c.load(ptr))), c.i(0));
    c.ret(c.load(b['i32.add'](ptr, c.bytes(i)), 1));
  });
  define(p, '$smaller', 2, (c, x, y) => {
    const b = c.b, nx = c.call('$size', x), ny = c.call('$size', y);
    c.returnIf(b['i32.ne'](nx, ny), b['i32.lt_u'](nx, ny));
    const loop = c.label('compare', ['i32']);
    c.goto(loop, nx);
    const [remaining] = c.bind(loop);
    c.returnIf(b['i32.eqz'](remaining), c.i(0));
    const i = c.add(remaining, -1);
    const a = c.call('$digit', x, i), d = c.call('$digit', y, i);
    c.returnIf(b['i32.ne'](a, d), b['i32.lt_u'](a, d));
    c.goto(loop, i);
  });
  define(p, '$wide', 3, (c, left, right, subtract) => {
    const b = c.b;
    term(left);
    term(right);
    const nx = c.call('$negative', left);
    const ny = b['i32.xor'](c.call('$negative', right), subtract);
    const difference = b['i32.xor'](nx, ny);
    const swap = c.call('$smaller', left, right);
    const x = term(b.select(right, left, swap)), y = term(b.select(left, right, swap));
    const negative = b.select(ny, nx, swap);
    const n = c.call('$size', x);
    // Reserve one possible carry word. No collection occurs during filling.
    const ptr = c.call('$alloc', c.bytes(c.add(n, 2)));
    const loop = c.label('digits', ['i32', 'i32']), finish = c.label('finish');
    c.goto(loop, c.i(0), c.i(0));
    const [i, carry] = c.bind(loop);
    const a = c.call('$digit', x, i), d = c.call('$digit', y, i);
    const delta = b.select(b['i32.sub'](a, d), b['i32.add'](a, d), difference);
    const total = b['i32.add'](delta, carry);
    const nextCarry = b['i32.shr_s'](total, c.i(BITS));
    const at = (index: V) => b['i32.add'](ptr, c.bytes(index));
    c.store(at(i), b['i32.and'](total, c.i(BASE - 1)), 1);
    const next = c.add(i, 1);
    c.branchOut(b['i32.eq'](next, n), finish);
    c.goto(loop, next, nextCarry);
    c.bind(finish);
    c.store(at(n), nextCarry, 1);

    // Remove high zeroes. Reclaim all scratch storage for an immediate result.
    const trim = c.label('trim', ['i32']), big = c.label('big', ['i32']);
    c.goto(trim, c.add(n, 1));
    const [len] = c.bind(trim);
    const high = c.load(at(len));
    const one = c.label('one');
    c.branchOut(b['i32.eq'](len, c.i(1)), one);
    c.branchOut(high, big, len);
    c.goto(trim, c.add(len, -1));
    c.bind(one);
    c.branchOut(b['i32.gt_u'](high, b.select(c.i(-MIN), c.i(MAX), negative)), big, len);
    c.set(G.top, ptr);
    c.ret(b['i32.shl'](b.select(b['i32.sub'](c.i(0), high), high, negative), c.i(2)));
    const [count] = c.bind(big);
    const sign = b.select(c.i(NEG), c.i(POS), negative);
    c.store(ptr, b['i32.or'](b['i32.shl'](count, c.i(SHIFT)), sign));
    c.set(G.top, at(c.add(count, 1)));
    c.ret(c.add(ptr, 1));
  });
  for (const op of ['add', 'sub']) {
    define(p, '$' + op, 2, (c, x, y) => {
      const b = c.b, slow = c.label('wide');
      c.branchOut(b['i32.or'](c.tag(x), c.tag(y)), slow);
      const result = b['i32.' + op](b['i32.shr_s'](x, c.i(2)), b['i32.shr_s'](y, c.i(2)));
      c.branchOut(b['i32.gt_u'](c.add(result, -MIN), c.i(MAX - MIN)), slow);
      c.ret(b['i32.shl'](result, c.i(2)));
      c.bind(slow);
      const ok = b['i32.and'](c.call('$integer', x), c.call('$integer', y));
      c.returnIf(b['i32.eqz'](ok), c.i(failure('ArithmeticError')));
      b['tail.call'](x, y, c.i(Number(op === 'sub')), { func: p.index('$wide') });
      b.ret(c.i(0));
    });
  }
}
