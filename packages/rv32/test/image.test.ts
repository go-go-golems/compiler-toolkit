// image.test.ts — code images: the container round-trips and refuses damage; an image written with the externals
// unbound and loaded with a resolver gives exactly the bytes the encoder (so GNU as + ld) gives with them known, at the
// link base and, when relocatable, at another; a loaded image runs in the emulator with its externals bound to hooks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemble, imageOf, readImage, writeImage, loadImage, relocate, abiHash, Machine, ImageError, X, utf8, fromUtf8, type Func } from '@go-go-golems/rv32';
import { fuzzUnits, BASE } from './corpus.ts';

const ABI = abiHash(['wasm-runtime v1', 'ctx: memory_base 0, memory_size 4', 'trap(code)', 'print_i32(v)']);

test('the container round-trips and refuses damage', () => {
  const meta = utf8('{"exports":["main"],"memory":{"min":1}} — ünïcode');
  const bytes = writeImage({ code: new Uint8Array([0x13, 0, 0, 0, 0x82, 0x80]), linkBase: BASE, symbols: { main: 0, tab: 4 }, relocs: [{ at: 0, kind: 'abs32', sym: 'host_fn', addend: 8 }], abiHash: ABI, relocatable: true, meta });
  const img = readImage(bytes);
  assert.deepEqual([img.version, img.abiHash, img.flags, img.linkBase, [...img.symbols], img.externs], [1, ABI, 1, BASE, [['main', 0], ['tab', 4]], ['host_fn']]);
  assert.deepEqual(img.relocs, [{ at: 0, kind: 'abs32', sym: 'host_fn', addend: 8 }]);
  assert.equal(fromUtf8(img.meta), fromUtf8(meta));
  const bad = (patch: (b: Uint8Array) => void, re: RegExp) => {
    const b = bytes.slice();
    patch(b);
    assert.throws(() => readImage(b), (e: unknown) => e instanceof ImageError && re.test(e.message));
  };
  bad((b) => (b[0] = 0x58), /bad magic/);
  bad((b) => (b[8] = 2), /version 2/);
  bad((b) => (b[HEADER_END + 1]! ^= 1), /CRC mismatch/);
  bad((b) => (b[32] = 0xff), /code outside the image/);
  assert.throws(() => readImage(bytes.subarray(0, 40)), /shorter than its header/);
});
const HEADER_END = 80;

test('fuzz units: unbound externals bound at load time give the encoder\'s bytes, at the link base and elsewhere', () => {
  const far = { ext_near: BASE + 0x2000000, ext_far: BASE + 0x2001000, ext_unreached: BASE + 0x2002000 };
  let moved = 0;
  for (const u of fuzzUnits(150, 7, true)) {
    const open = assemble(u.funcs, { base: BASE });
    const bytes = imageOf(open, { abiHash: ABI });
    const img = readImage(bytes);
    const code = img.code.slice();
    relocate(img, code, BASE, (n) => far[n as keyof typeof far]);
    assert.deepEqual(code, assemble(u.funcs, { base: BASE, syms: far }).bytes, u.name);
    if (open.baseFree) {
      const base2 = BASE + 0x123400;
      const code2 = img.code.slice();
      relocate(img, code2, base2, (n) => far[n as keyof typeof far]);
      assert.deepEqual(code2, assemble(u.funcs, { base: base2, syms: far }).bytes, `${u.name} at 0x${base2.toString(16)}`);
      moved++;
    }
  }
  assert.equal(moved, 150);
});

test('fuzz units at bases across the address space, the upper half too: the encoder gives what relocate gives', () => {
  // Addresses are unsigned: 0x7ffffff0 puts code across 2 GiB, the others wholly above it (PR #5 review: layout
  // aligned with `& ~3`, which turned them negative). The externals are bound far from every base, so no call is relaxed.
  const far = { ext_near: 0x50000000, ext_far: 0x50001000, ext_unreached: 0x50002000 };
  for (const u of fuzzUnits(40, 11, true)) {
    const img = readImage(imageOf(assemble(u.funcs, { base: BASE }), { abiHash: ABI }));
    for (const base of [0x7ffffff0, 0x80000000, 0x90000000, 0xc0000004, 0xffe00000]) {
      const at = assemble(u.funcs, { base, syms: far });
      assert.equal(at.base, base);
      for (const [name, a] of at.symbols) assert.ok(a >= base && a < base + at.size, `${u.name}: ${name} at 0x${a.toString(16)} in [0x${base.toString(16)}, +${at.size})`);
      const code = img.code.slice();
      relocate(img, code, base, (n) => far[n as keyof typeof far]);
      assert.deepEqual(code, at.bytes, `${u.name} at 0x${base.toString(16)}`);
    }
  }
});

test('an image loaded into the emulator, its externals bound to hooks, moved to another base', () => {
  // f(n) = sum over i < n of table[i % 3](i), through a jump table; each case calls the host's twice()
  const funcs: Func[] = [
    { name: 'f', code: [
      { op: 'addi', rd: X.sp, rs1: X.sp, imm: -16 }, { op: 'sw', rs2: X.ra, rs1: X.sp, imm: 12 }, { op: 'sw', rs2: X.s0, rs1: X.sp, imm: 8 },
      { op: 'sw', rs2: X.s1, rs1: X.sp, imm: 4 }, { op: 'sw', rs2: X.s2, rs1: X.sp, imm: 0 },
      { op: 'mv', rd: X.s0, rs1: X.a0 }, { op: 'li', rd: X.s1, imm: 0 }, { op: 'li', rd: X.s2, imm: 0 },
      { label: 'loop' }, { op: 'bge', rs1: X.s2, rs2: X.s0, target: 'done' },
      { op: 'li', rd: X.t0, imm: 3 }, { op: 'remu', rd: X.t0, rs1: X.s2, rs2: X.t0 }, { op: 'slli', rd: X.t0, rs1: X.t0, imm: 2 },
      { op: 'lui', rd: X.t1, sym: 'cases', reloc: 'hi' }, { op: 'add', rd: X.t1, rs1: X.t1, rs2: X.t0 }, { op: 'lw', rd: X.t1, rs1: X.t1, sym: 'cases', reloc: 'lo' },
      { op: 'mv', rd: X.a0, rs1: X.s2 }, { op: 'jr', rs1: X.t1 },
      { label: 'c0' }, { op: 'call', sym: 'twice' }, { op: 'j', target: 'next' },
      { label: 'c1' }, { op: 'addi', rd: X.a0, rs1: X.a0, imm: 100 }, { op: 'j', target: 'next' },
      { label: 'c2' }, { op: 'lla', rd: X.a1, sym: 'g' }, { op: 'jalr', rs1: X.a1 },
      { label: 'next' }, { op: 'add', rd: X.s1, rs1: X.s1, rs2: X.a0 }, { op: 'addi', rd: X.s2, rs1: X.s2, imm: 1 }, { op: 'j', target: 'loop' },
      { label: 'done' }, { op: 'mv', rd: X.a0, rs1: X.s1 },
      { op: 'lw', rd: X.ra, rs1: X.sp, imm: 12 }, { op: 'lw', rd: X.s0, rs1: X.sp, imm: 8 }, { op: 'lw', rd: X.s1, rs1: X.sp, imm: 4 }, { op: 'lw', rd: X.s2, rs1: X.sp, imm: 0 },
      { op: 'addi', rd: X.sp, rs1: X.sp, imm: 16 }, { op: 'ret' },
    ], tables: [{ name: 'cases', labels: ['c0', 'c1', 'c2'] }] },
    { name: 'g', code: [{ op: 'slli', rd: X.a0, rs1: X.a0, imm: 4 }, { op: 'tail', sym: 'twice' }] },
  ];
  const a = assemble(funcs, { base: BASE });
  assert.deepEqual(a.unresolved, ['twice']);
  const bytes = imageOf(a, { abiHash: ABI, meta: utf8('{}') });
  const want = Array.from({ length: 10 }, (_, i) => [i * 2, i + 100, i * 16 * 2][i % 3]!).reduce((s, v) => s + v, 0);
  for (const base of [BASE, BASE + 0x40000]) {
    const m = new Machine({ checks: true });
    const host = 0x4fc00000;
    m.hook(host, (m) => m.ret(m.x[10]! * 2));
    const { symbols } = loadImage(m, bytes, { base, abiHash: ABI, resolve: (n) => ({ twice: host })[n]! });
    m.map('stack', 0x4ff00000, 0x1000, 'rw');
    const r = m.call(symbols.get('f')!, [10], { sp: 0x4ff01000 });
    assert.deepEqual([r.reason, r.a0], ['return', want], `at 0x${base.toString(16)}`);
  }
  assert.throws(() => loadImage(new Machine(), bytes, { abiHash: ABI ^ 1, resolve: () => 0 }), /ABI hash/);
});
