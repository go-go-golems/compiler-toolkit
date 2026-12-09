// Block layout (common/layout.ts): reverse postorder, with cold blocks last. A block is cold when it only traps, or when
// its mid block is marked cold (mid's COLD, rtq's deferred), which the toolkit carries to the machine IR's blocks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLD, Mid } from '@go-go-golems/ctk-mid';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { layoutBlocks } from '../src/common/layout.ts';

/** f(x) = x >= 0 ? fast(x) : slow(x): reverse postorder visits the second successor first, so `slow` comes before
 * `fast` unless it is marked */
function build(markSlow: boolean) {
  const mod = Mid.module();
  const fn = mod.fn('f', [null], (b0: unknown, x: unknown) => {
    const b = b0 as AnyBuilder & Record<string, (...a: unknown[]) => unknown>;
    const slow = b.block('slow');
    const fast = b.block('fast');
    if (markSlow) COLD.set(slow, true);
    b.br(b['i32.ge_s'](x, b['i32.const'](0)), fast.to(), slow.to());
    b.at(slow);
    b.ret(b['i32.mul'](x, b['i32.const'](3)));
    b.at(fast);
    b.ret(x);
  });
  return fn;
}

const order = (markSlow: boolean) => layoutBlocks(build(markSlow), blk => COLD.has(blk)).map(blk => blk.name);

test('a block marked cold is laid out after the others; unmarked, reverse postorder places it', () => {
  assert.deepEqual(order(false), ['entry', 'slow', 'fast']);
  assert.deepEqual(order(true), ['entry', 'fast', 'slow']);
});
