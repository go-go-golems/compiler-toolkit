// The compiler end to end on a synthetic program (synthetic.ts), with no commercial ROM, so CI runs it. It checks what
// must hold whatever the machine code is: discovery finds the program's blocks, and each region compiles to functions
// that encode, with and without compressed instructions, and an entry for each of its blocks in record order. The
// exact machine code is not gated here (the monorepo's AGENTS.md, "Gates"); `npm run golden` reports it, against the
// rows pinned in tests/golden/check.ts, as a diagnostic. What it does is checked by make cpu-test (the semantics) and
// tools/gbrv.py compare on the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticRom, goldenSetup } from './synthetic.ts';
import * as D from '../../compiler/frontend/discover.ts';
import { recordsOf } from '../../compiler/frontend/records.ts';
import { compileRegion } from '../../compiler/compile.ts';
import { encode } from '../../compiler/rv32/encode.ts';

test('the synthetic program: discovery finds its blocks; each region compiles and encodes, one entry per block', () => {
  const rom = syntheticRom();
  const { L, base, syms } = goldenSetup();
  const { regions } = recordsOf(rom, D.emptyProfile(), 32);
  assert.equal(regions.length, 2);
  // the entry, the loop's head and body, the store-and-call, the increment: [bank, pc, instructions]
  assert.deepEqual(regions[0].slice(-5), [[0, 0x100, 2], [0, 0x150, 2], [0, 0x153, 2], [0, 0x156, 2], [0, 0x160, 5]]);
  regions.forEach((rec, k) => {
    const r = compileRegion(rom, rec, k, { L, tag: 'synth' });
    assert.deepEqual(r.group.map((b) => [b.bank, b.pc]), rec.map(([bank, pc]) => [bank, pc]), `r${k}: one block per record, in order`);
    assert.ok(r.fns.length > 0, `r${k}: functions`);
    for (const rvc of [false, true]) {
      const e = encode(r.tm, r.fns, { base, syms, rvc });
      assert.ok(e.size > 0 && e.size === e.bytes.length, `r${k} rvc=${rvc}: encoded`);
      assert.equal(e.size % (rvc ? 2 : 4), 0, `r${k} rvc=${rvc}: whole instructions`);
    }
  });
});
