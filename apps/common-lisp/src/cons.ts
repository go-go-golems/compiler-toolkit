import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import { NIL, PAIR, TRUE } from './atoms.ts';

/** One context slot holds the next free address throughout a run. Every
 * cell and every page start is 16-byte aligned, so a cell cannot straddle pages. */
export function allocate(b: AnyBuilder, ctx: V, car: V, cdr: V, offset: number) {
  const ctl = new MidControl(b);
  const field = { offset, align: 2 };
  const i = (n: number) => b['i32.const'](n);
  const address = b['i32.load'](ctx, field);
  const next = b['i32.add'](address, i(16));
  const trap = ctl.label('full'), grow = ctl.label('grow'), ready = ctl.label('ready');
  ctl.branchOut(b['i32.eqz'](next), trap);
  const page = b['i32.shr_u'](address, i(16));
  ctl.branch(b['i32.eq'](page, b['memory.size']()), grow, ready);
  ctl.bind(grow);
  ctl.branch(b['i32.eq'](b['memory.grow'](i(1)), i(-1)), trap, ready);
  ctl.bind(trap);
  b.unreachable();
  ctl.bind(ready);
  b['i32.store'](ctx, next, field);
  b['i64.store'](address, car, { offset: 0, align: 3 });
  b['i64.store'](address, cdr, { offset: 8, align: 3 });
  ctl.ret(b['i64.or'](b['i64.extend_i32_u'](address), b['i64.const'](PAIR)));
}

export function inspect(b: AnyBuilder, op: 'car' | 'cdr' | 'consp' | 'integerp' | 'symbolp', x: V): V {
  const w = (n: bigint) => b['i64.const'](n);
  const tagged = (tag: bigint, mask = 3n) => b['i64.eq'](b['i64.and'](x, w(mask)), w(tag));
  const truth = (yes: V) => b.select(w(TRUE), w(NIL), yes);
  if (op === 'integerp') return truth(tagged(0n, 1n));
  if (op === 'symbolp') return truth(tagged(1n));
  if (op === 'consp') return truth(tagged(PAIR));
  const ctl = new MidControl(b);
  const done = ctl.label(op, ['i64']);
  ctl.branchOut(b['i64.eq'](x, w(NIL)), done, x);
  const valid = ctl.label('pair'), invalid = ctl.label('invalid');
  ctl.branch(tagged(PAIR), valid, invalid);
  ctl.bind(invalid);
  b.unreachable();
  ctl.bind(valid);
  const address = b['i32.wrap_i64'](b['i64.sub'](x, w(PAIR)));
  ctl.goto(done, b['i64.load'](address, { offset: op === 'car' ? 0 : 8, align: 3 }));
  return ctl.bind(done)[0];
}
