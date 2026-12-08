// decode.test.ts — the decoder on everything the encoder makes (the sweep's lines, compressed and not), every 16-bit
// value, and the disassembler's text (tools/gas-check.ts compares that text with objdump on the whole corpus).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { form, expand, encode32, decodeAt, decodeC, decode32, disasm, assemble, X, type Inst } from '@go-go-golems/rv32';
import { sweepUnit, BASE } from './corpus.ts';

// what an instruction does, up to the equivalences RVC uses: addi rd, rs, 0 = add rd, zero, rs (c.mv), and the
// commutative ops with their sources in either order (c.add, c.and, c.or, c.xor)
function meaning(w: number): string {
  const d = decode32(w)!;
  let { op, rd, rs1, rs2, imm } = d;
  if (op === 'addi' && imm === 0 && rs1 !== 0) [op, rs1, rs2] = ['add', 0, rs1];
  if (['add', 'and', 'or', 'xor'].includes(op) && rs1 > rs2) [rs1, rs2] = [rs2, rs1];
  return d.fmt === 'R' || op === 'add' ? `${op} ${rd} ${rs1} ${rs2}` : `${d.word >>> 0}`;
}

test('every line of the sweep decodes to the instruction it was assembled from', () => {
  let n = 0, c = 0;
  for (const rvc of [true, false])
    for (const fn of sweepUnit(rvc).funcs)
      for (const line of fn.code) {
        const m = line as Inst;
        const pieces = form(m, rvc), bases = expand(m);
        assert.equal(pieces.length, bases.length, m.op);
        pieces.forEach(([size, word], i) => {
          const bytes = new Uint8Array(4);
          new DataView(bytes.buffer).setUint32(0, word, true);
          const d = decodeAt(bytes, 0)!;
          assert.ok(d, `${m.op} decodes`);
          assert.equal(d.size, size);
          const [op, fields] = bases[i]!;
          if (size === 2 && m.op === 'unimp') return assert.equal(d.name, 'c.unimp');
          assert.equal(meaning(d.word), meaning(encode32(op, fields)), JSON.stringify(m));
          n++;
          if (size === 2) c++;
        });
      }
  assert.ok(n > 140000 && c > 1900, `${n} decoded, ${c} compressed`);
});

test('every legal 16-bit value expands to a decodable 32-bit instruction', () => {
  let legal = 0;
  for (let h = 0; h < 0x10000; h++) {
    if ((h & 3) === 3) continue;
    const c = decodeC(h);
    if (!c || h === 0) continue;
    legal++;
    assert.ok(decode32(c.word), `0x${h.toString(16)} (${c.name}) expands to 0x${c.word.toString(16)}`);
  }
  assert.equal(legal, 37015); // RV32C + RV32FC: no c.fld/c.fsd(sp), no Zcb, no shift amounts >= 32
});

test('disassembly text', () => {
  const e = assemble([{ name: 'f', code: [{ label: 'top' }, { op: 'addi', rd: X.sp, rs1: X.sp, imm: -16 }, { op: 'fadd.s', rd: 10, rs1: 11, rs2: 12, rm: 0 }, { op: 'beqz', rs1: X.s0, target: 'top' }, { op: 'ret' }] }], { base: BASE });
  assert.deepEqual(disasm(e.bytes, BASE), [
    '48000000:\t1141\tc.addi\tsp,-16',
    '48000002:\t00c58553\tfadd.s\tfa0,fa1,fa2,rne',
    '48000006:\tdc6d\tc.beqz\ts0,0x48000000',
    '48000008:\t8082\tc.jr\tra',
    '4800000a:\t0000\tc.unimp',
  ]);
});
