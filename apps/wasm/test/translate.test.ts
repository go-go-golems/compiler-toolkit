// Translation to SSA: block parameters for exactly the locals a loop changes, unreachable code left out, multi-value
// through block parameters and projections, br_table as a switch, and a type on every value.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../src/compile.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import { I, wasm } from './asm.ts';

test('a loop header gets parameters for the locals the loop changes, and no others', () => {
  // sum(n): s = 0; i = 0; do { s += i; i += 1 } while (i < n); return s
  const c = compile(
    wasm({
      types: [[['i32'], ['i32']]],
      funcs: [
        {
          type: 0,
          locals: ['i32', 'i32'],
          export: 'sum',
          body: [
            I.loop(),
            ...[I.get(2), I.get(1), I['i32.add'], I.set(2)],
            ...[I.get(1), I.i32(1), I['i32.add'], I.tee(1)],
            ...[I.get(0), I['i32.lt_s'], I.br_if(0)],
            I.end,
            I.get(2),
          ],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  f.apply(tk.std.verifySSA);
  const head = f.blocks.find(b => b.name.startsWith('loop'))!;
  assert.equal(head.params.length, 2); // i and s; n is not changed in the loop
  assert.deepEqual(
    head.params.map(p => p.type),
    ['i32', 'i32'],
  );
  assert.equal(f.params[0].type, 'i32');
  assert.deepEqual(instantiate(c).invoke('sum', [10]), [45]);
});

test('a local read in a loop it is not written in is no parameter (trivial parameters are removed)', () => {
  // while (i < n) i += 1, with n read in the loop: a read of n in the unsealed header makes an incomplete parameter,
  // which becomes trivial (n on both edges) and is removed when the header is sealed
  const c = compile(
    wasm({
      types: [[['i32'], ['i32']]],
      funcs: [
        {
          type: 0,
          locals: ['i32'],
          export: 'count',
          body: [
            I.block(),
            I.loop(),
            ...[I.get(1), I.get(0), I['i32.lt_s'], I['i32.eqz'], I.br_if(1)],
            ...[I.get(1), I.i32(1), I['i32.add'], I.set(1), I.br(0)],
            I.end,
            I.end,
            I.get(1),
          ],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  f.apply(tk.std.verifySSA);
  const head = f.blocks.find(b => b.name.startsWith('loop'))!;
  assert.equal(head.params.length, 1);
  assert.deepEqual(instantiate(c).invoke('count', [7]), [7]);
});

test('code after br is validated but not translated', () => {
  const c = compile(
    wasm({
      types: [[[], ['i32']]],
      funcs: [
        {
          type: 0,
          export: 'f',
          body: [I.block('i32'), I.i32(1), I.br(0), I.i32(2), I['i32.add'], I.end],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  assert.equal(f.values('i32.add').length, 0);
  assert.deepEqual(
    f.values('i32.const').map(v => v.value),
    [1],
  );
  assert.deepEqual(instantiate(c).invoke('f', []), [1]);
});

test('multi-value: a block with parameters and results, a call with two results', () => {
  // type 0: [] -> [i32 i32]; type 1: [] -> [i32]; type 2: [i32] -> [i32 i32]
  const c = compile(
    wasm({
      types: [
        [[], ['i32', 'i32']],
        [[], ['i32']],
        [['i32'], ['i32', 'i32']],
      ],
      funcs: [
        { type: 0, body: [I.i32(7), I.block(2), I.i32(2), I.end] },
        { type: 1, export: 'f', body: [I.call(0), I['i32.sub']] },
      ],
    }),
  );
  const g = c.ir.fns[1];
  const call = g.values('call')[0];
  assert.equal(call.type, 'tuple');
  assert.deepEqual(
    g.values('proj').map(p => [p.index, p.type]),
    [
      [0, 'i32'],
      [1, 'i32'],
    ],
  );
  assert.deepEqual(instantiate(c).invoke('f', []), [5]);
});

test('br_table is a switch', () => {
  // f(x) = [10, 20][x] or 30
  const c = compile(
    wasm({
      types: [[['i32'], ['i32']]],
      funcs: [
        {
          type: 0,
          export: 'f',
          body: [
            ...[I.block(), I.block(), I.block()],
            ...[I.get(0), I.br_table([0, 1], 2)],
            ...[I.end, I.i32(10), I.return],
            ...[I.end, I.i32(20), I.return],
            ...[I.end, I.i32(30)],
          ],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  assert.equal(f.values('switch').length, 1);
  const inst = instantiate(c);
  assert.deepEqual(
    [0, 1, 2, -1].map(x => inst.invoke('f', [x])[0]),
    [10, 20, 30, 30],
  );
});

test('a NaN payload survives a call, a local and reinterpret', () => {
  const c = compile(
    wasm({
      types: [[['f32'], ['i32']]],
      funcs: [{ type: 0, locals: ['f32'], export: 'f', body: [I.get(0), I['f32.neg'], I.set(1), I.get(1), I['i32.reinterpret_f32']] }],
    }),
  );
  assert.deepEqual(instantiate(c).invoke('f', [0x7fa00001]), [0xffa00001 | 0]);
});

/**
 * A sieve, compiled by clang 18 (--target=wasm32 -O2) from:
 *   static unsigned char flags[1 << 20];
 *   static unsigned sieve(unsigned limit) {
 *     for (unsigned i = 0; i < limit; i++) flags[i] = 1;
 *     flags[0] = flags[1] = 0;
 *     for (unsigned i = 2; (unsigned long long)i * i < limit; i++)
 *       if (flags[i]) for (unsigned j = i * i; j < limit; j += i) flags[j] = 0;
 *     unsigned count = 0;
 *     for (unsigned i = 0; i < limit; i++) count += flags[i];
 *     return count;
 *   }
 *   unsigned f(unsigned n) { unsigned h = 0; for (unsigned r = 0; r < n; r++) h = h * 31 + sieve((1 << 20) - (r & 255)); return h; }
 * (with a byte-loop memset). Removing a trivial parameter can make the parameter it was replaced with trivial too;
 * a read of a local must then get that one's replacement, not the removed parameter.
 */
const SIEVE =
  '0061736d01000000010d0260037f7f7f017f60017f017f03030200010405017001010105030100120609017f01418088c400' +
  '0b070e02066d656d6f72790200016600010a8404029a0101037f02402002450d002000210320022104024020024107712205' +
  '450d0020024178712104200021030340200320013a0000200341016a21032005417f6a22050d000b0b20024108490d000340' +
  '200320013a0007200320013a0006200320013a0005200320013a0004200320013a0003200320013a0002200320013a000120' +
  '0320013a0000200341086a2103200441786a22040d000b0b20000be50204087f017e027f017e0240024020000d0041002101' +
  '0c010b4100210241002103410021044100210103404180888080004101418080c000200441ff01716b220510808080800021' +
  '06410041003b01808880800020024103712107418080c000200341ff01716b41fcffff007121082005ad21094102210a0340' +
  '0240200a20066a2d0000450d00200a200a6c220b20054f0d000340200b20066a41003a0000200b200a6a220b2005490d000b' +
  '0b200a41016a220aad220c200c7e2009540d000b200541037121054100210b4100210a0340200a200b20066a2d00006a200b' +
  '4181888080006a2d00006a200b4182888080006a2d00006a200b4183888080006a2d00006a210a2008200b41046a220b470d' +
  '000b02402005450d00410021050340200a200b20056a20066a2d00006a210a2007200541016a2205470d000b0b200241036a' +
  '2102200341016a2103200a2001411f6c6a2101200441016a22042000470d000b0b20010b0032046e616d650009087265702e' +
  '7761736d010c0200066d656d736574010166071201000f5f5f737461636b5f706f696e74657200380970726f647563657273' +
  '010c70726f6365737365642d6279010c5562756e747520636c616e671131382e312e332028317562756e74753129002c0f74' +
  '61726765745f6665617475726573022b0f6d757461626c652d676c6f62616c732b087369676e2d657874';

test('a trivial parameter whose replacement is removed as well leaves no use of a removed value (a sieve)', () => {
  const bytes = new Uint8Array(SIEVE.match(/../g)!.map(h => parseInt(h, 16)));
  const c = compile(bytes);
  assert.doesNotThrow(() => c.ir.apply(tk.std.verifySSA));
});
