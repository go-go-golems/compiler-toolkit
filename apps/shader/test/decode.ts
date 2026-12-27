// Independent byte reader for the test profile. It checks addressing, GRF regions and payloads,
// but models neither scoreboard timing nor caches. Never use it as a hardware validator.
import assert from 'node:assert/strict';

export function execute(code: Uint8Array, input: Uint32Array, curbe?: Uint8Array): Uint32Array {
  const bytes = new DataView(code.buffer, code.byteOffset, code.byteLength);
  assert.equal(code.length % 16, 0);
  assert.equal(input.length % 8, 0);
  const output = new Uint32Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const lane = i % 8;
    const registers = new Map<number, number>();
    if (curbe)
      registers.set(1, new DataView(curbe.buffer, curbe.byteOffset, curbe.byteLength).getUint32(lane * 4, true));
    function read(r: number) {
      const value = registers.get(r);
      if (value === undefined) throw Error('uninitialized r' + r);
      return value;
    }
    let loads = 0,
      stores = 0,
      eot = false;
    for (let pc = 0; pc < code.length; pc += 16) {
      assert.ok(!eot);
      const inst = bytes.getBigUint64(pc, true) | (bytes.getBigUint64(pc + 8, true) << 64n);
      function bits(hi: number, lo: number) {
        return Number((inst >> BigInt(lo)) & ((1n << BigInt(hi - lo + 1)) - 1n));
      }
      const op = bits(6, 0),
        dst = bits(63, 56),
        a = bits(79, 72),
        b = bits(111, 104);
      assert.equal(bits(29, 29), 0);
      if (op === 1) {
        assert.equal(bits(15, 8), 0x20);
        continue;
      }
      assert.equal(bits(18, 16), 3);
      if (op === 49) {
        const desc =
          bits(91, 81) |
          (bits(121, 113) << 11) |
          (bits(55, 51) << 20) |
          (bits(71, 67) << 25) |
          (bits(123, 122) << 30);
        assert.equal((desc >>> 25) & 15, 1);
        if (bits(34, 34)) {
          assert.equal(bits(95, 92), 7);
          assert.ok(a >= 112 && a < 128);
          assert.equal(read(a), lane === 1 ? i >>> 3 : 0);
          eot = true;
          continue;
        }
        assert.equal(bits(95, 92), 12);
        assert.equal((desc >>> 8) & 63, 46);
        assert.equal(read(a), i * 4);
        if (((desc >>> 14) & 31) === 1) {
          assert.equal(desc & 255, 0);
          assert.equal((desc >>> 20) & 31, 1);
          registers.set(dst, input[i]);
          loads++;
        } else {
          assert.equal((desc >>> 14) & 31, 9);
          assert.equal(desc & 255, 1);
          assert.equal(bits(103, 99), 1);
          output[i] = read(b);
          stores++;
        }
        continue;
      }
      assert.ok(dst > 0 && dst < 128);
      let value: number;
      if (op === 97) {
        if (bits(46, 46)) {
          const imm = bits(127, 96);
          value = bits(43, 40) === 0 ? (imm >>> (lane * 4)) & 15 : imm;
        } else {
          assert.equal(a, 0);
          value = lane === 1 ? i >>> 3 : 0;
        }
      } else {
        if (a === 0) assert.equal(bits(71, 67), 4);
        const x = a === 0 ? i >>> 3 : read(a);
        let y = bits(47, 47) ? bits(127, 96) : read(b);
        if (op === 65) {
          assert.equal(bits(91, 88), 1);
          assert.equal(bits(97, 96), 2);
          y = (y >>> (bits(103, 99) * 8)) & 65535;
        }
        switch (op) {
          case 64:
            value = x + y;
            break;
          case 65:
            value = Math.imul(x, y);
            break;
          case 101:
            value = x & y;
            break;
          case 102:
            value = x | y;
            break;
          case 103:
            value = x ^ y;
            break;
          case 104:
            value = x >>> y;
            break;
          case 105:
            value = x << y;
            break;
          default:
            throw Error('unexpected opcode ' + op);
        }
      }
      registers.set(dst, value >>> 0);
    }
    assert.ok(eot && loads === 1 && stores === 1);
  }
  return output;
}
