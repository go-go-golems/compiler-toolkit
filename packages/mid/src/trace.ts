import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import type { MidControl } from './control.ts';

/** keepGcRoots reserves the same space for each precise root, even for i32. */
export const ROOT_SLOT_BYTES = 8;

/**
 * Emit a moving collector's in-place walk of an aligned, fixed [start,end)
 * range in memory32. The caller selects only tagged words. The forward
 * callback emits the update of one such word and returns its new value. Each step, including
 * the last, must fit i32 without wrapping. Fields are densely packed.
 */
export function emitTraceRange(
  c: MidControl, start: AnyValue, end: AnyValue,
  { slots, type, forward }: { slots: 'roots' | 'fields'; type: 'i32' | 'i64'; forward: (word: AnyValue) => AnyValue },
): void {
  const b = c.b;
  const access = { align: type === 'i64' ? 3 : 2, offset: 0 };
  const stride = slots === 'roots' ? ROOT_SLOT_BYTES : 1 << access.align;
  const loop = c.label(slots, ['i32'], true), done = c.label('traced');
  c.goto(loop, start);
  const [at] = c.bind(loop);
  c.branchOut(b['i32.ge_u'](at, end), done);
  const value = b[`${type}.load`](at, access);
  b[`${type}.store`](at, forward(value), access);
  c.goto(loop, b['i32.add'](at, b['i32.const'](stride)));
  c.seal(loop);
  c.bind(done);
}
