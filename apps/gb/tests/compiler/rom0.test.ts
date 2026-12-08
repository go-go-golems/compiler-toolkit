// MBC1 mode 1 can map a bank other than 0 at 0x0000-0x3FFF when the ROM has more than 32 banks (runtime/gb_core.c),
// so code in a switchable bank must read that area at run time, not fold bank 0's bytes (PR #19 review). A synthetic
// ROM, no commercial data: `ld a,(0x0200)` in bank 33, with different bytes at 0x0200 in banks 0 and 32.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { residualOf, rom0Remaps } from '../../compiler/frontend/module.ts';

function rom(size: number) {
  const r = new Uint8Array(size);
  r[0x200] = 0xa5; // bank 0
  if (size > 32 * 0x4000) r[32 * 0x4000 + 0x200] = 0x5a; // bank 32, what mode 1 maps for banks 32-63
  r.set([0xfa, 0x00, 0x02], (33 * 0x4000 + 0x100) % size); // 4100: ld a,(0x0200)
  r.set([0xfa, 0x00, 0x02], 32 * 0x4000 + 0x300 < size ? 32 * 0x4000 + 0x300 : 0x300); // 0300 in ROM0 bank 32: the same
  return r;
}
const constA = (ss: readonly any[]) => ss.find((s) => s.s === 'set' && s.name === 'A')?.e;

test('ROM0 reads from a switchable bank fold only when MBC1 cannot remap ROM0', () => {
  const small = rom(0x80000), large = rom(0x100000);
  assert.equal(rom0Remaps(small), false);
  assert.equal(rom0Remaps(large), true);
  // 512 KB: bank 0 is always at 0x0000-0x3FFF, so the byte is a constant
  assert.deepEqual(constA(residualOf(small, 33 % 32, 0x4100, undefined)), { k: 'const', w: 8, v: 0xa5 });
  // 1 MB: a load at run time, and no constant from either bank
  const r = residualOf(large, 33, 0x4100, undefined);
  assert.ok(r.some((s: any) => s.s === 'load' && s.a.k === 'const' && s.a.v === 0x200), JSON.stringify(r));
  assert.notEqual(constA(r)?.k, 'const');
});

test('code at 0x0000-0x3FFF compiled for ROM0 bank 32 reads bank 32, not bank 0', () => {
  const large = rom(0x100000);
  assert.deepEqual(constA(residualOf(large, 32, 0x0300, undefined)), { k: 'const', w: 8, v: 0x5a });
});
