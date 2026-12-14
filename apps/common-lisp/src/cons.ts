import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import { NIL, PAIR, TRUE } from './atoms.ts';

/** All allocation sizes are nonzero multiples of sixteen bytes. Strings can
 * occupy several pages. Cells and strings share the per-invocation frontier. */
export function reserve(b: AnyBuilder, ctx: V, offset: number, bytes: V) {
  const ctl = new MidControl(b);
  const field = { offset, align: 2 };
  const i = (n: number) => b['i32.const'](n);
  const address = b['i32.load'](ctx, field);
  const next = b['i32.add'](address, bytes);
  const trap = ctl.label('full'), grow = ctl.label('grow'), ready = ctl.label('ready');
  ctl.branchOut(b['i32.le_u'](next, address), trap);
  const pages = b['memory.size']();
  const need = b['i32.add'](i(1), b['i32.shr_u'](b['i32.sub'](next, i(1)), i(16)));
  ctl.branch(b['i32.gt_u'](need, pages), grow, ready);
  ctl.bind(grow);
  ctl.branch(b['i32.eq'](b['memory.grow'](b['i32.sub'](need, pages)), i(-1)), trap, ready);
  ctl.bind(trap);
  b.unreachable();
  ctl.bind(ready);
  b['i32.store'](ctx, next, field);
  return address;
}

export function allocate(b: AnyBuilder, ctx: V, car: V, cdr: V, offset: number) {
  const address = reserve(b, ctx, offset, b['i32.const'](16));
  b['i64.store'](address, car, { offset: 0, align: 3 });
  b['i64.store'](address, cdr, { offset: 8, align: 3 });
  b.ret(b['i64.or'](b['i64.extend_i32_u'](address), b['i64.const'](PAIR)));
}

export function inspect(b: AnyBuilder, op: 'car' | 'cdr' | 'consp' | 'integerp' | 'symbolp', x: V): V {
  const w = (n: bigint) => b['i64.const'](n);
  const tagged = (tag: bigint, mask = 3n) => b['i64.eq'](b['i64.and'](x, w(mask)), w(tag));
  const truth = (yes: V) => b.select(w(TRUE), w(NIL), yes);
  if (op === 'integerp') return truth(tagged(0n, 1n));
  if (op === 'symbolp') return truth(tagged(1n));
  if (op === 'consp') return truth(tagged(PAIR, 15n));
  const ctl = new MidControl(b);
  const done = ctl.label(op, ['i64']);
  ctl.branchOut(b['i64.eq'](x, w(NIL)), done, x);
  const valid = ctl.label('pair'), invalid = ctl.label('invalid');
  ctl.branch(tagged(PAIR, 15n), valid, invalid);
  ctl.bind(invalid);
  b.unreachable();
  ctl.bind(valid);
  const address = b['i32.wrap_i64'](b['i64.sub'](x, w(PAIR)));
  ctl.goto(done, b['i64.load'](address, { offset: op === 'car' ? 0 : 8, align: 3 }));
  return ctl.bind(done)[0];
}
