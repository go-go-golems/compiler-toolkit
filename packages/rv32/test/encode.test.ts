// encode.test.ts — the encoder: GNU as + ld's bytes on the generated corpus (CRCs recorded by tools/gas-check.ts),
// and the encoder's contract on small cases (relocations, unresolved externals, errors).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemble, crc32, form, printAs, X, type Func } from '@go-go-golems/rv32';
import { corpus, BASE } from './corpus.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/gas-corpus.json', import.meta.url), 'utf8')) as {
  toolchain: string;
  units: Record<string, { size: number; crc: number }>;
};

test('the corpus: the same bytes as GNU as + ld (recorded CRCs)', () => {
  const units = corpus();
  assert.equal(units.length, Object.keys(fixture.units).length, 'the corpus and the fixture have the same units');
  let insts = 0;
  for (const u of units) {
    const e = assemble(u.funcs, { base: u.base, syms: u.syms, rvc: u.rvc });
    const want = fixture.units[u.name];
    assert.ok(want, `${u.name} is recorded`);
    assert.deepEqual({ size: e.bytes.length, crc: crc32(e.bytes) }, want, u.name);
    insts += e.insts;
  }
  assert.ok(insts > 700000);
});

test('compressed choices follow the written line', () => {
  const w = (op: string, f: object = {}) => form({ op, ...f });
  assert.deepEqual(w('ret'), [[2, 0x8082]]);
  assert.deepEqual(w('jalr', { rd: 0, rs1: X.ra, imm: 0 }), [[4, 0x00008067]]); // printed jalr zero, 0(ra): 32-bit
  assert.deepEqual(w('li', { rd: X.a0, imm: 5 }), [[2, 0x4515]]);
  assert.deepEqual(w('addi', { rd: X.sp, rs1: X.sp, imm: -16 }), [[2, 0x1141]]); // c.addi, not c.addi16sp
  assert.deepEqual(w('li', { rd: X.zero, imm: 4096 }), [[4, 0x00001037], [2, 0x0001]]); // load_const with x0
  assert.deepEqual(w('flw', { rd: 8, rs1: X.sp, imm: 4 }), [[2, 0x6412]]); // c.flwsp
  assert.deepEqual(w('fadd.s', { rd: 10, rs1: 11, rs2: 12 }), [[4, 0x00c5f553]]); // rm omitted: dyn (7)
  assert.deepEqual(w('fadd.s', { rd: 10, rs1: 11, rs2: 12, rm: 0 }), [[4, 0x00c58553]]);
});

test('externals: resolved like ld, or left to the loader with a relocation', () => {
  const f: Func[] = [
    { name: 'f', code: [{ op: 'call', sym: 'g' }, { op: 'call', sym: 'host' }, { op: 'lla', rd: X.a0, sym: 'tab' }, { label: 'L' }, { op: 'ret' }], tables: [{ name: 'tab', labels: ['L', 'L'] }] },
    { name: 'g', code: [{ op: 'ret' }] },
  ];
  const e = assemble(f, { base: BASE });
  assert.deepEqual(e.unresolved, ['host']);
  assert.equal(e.calls.cjal, 1); // f calls g within c.jal reach
  assert.equal(e.calls.far, 1); // host: not relaxed, left to the loader
  assert.deepEqual(e.relocs.map((r) => [r.kind, r.sym]), [['call', 'host'], ['pcrel', null], ['abs32', null], ['abs32', null]]);
  const tab = e.symbols.get('tab')!;
  assert.equal(new DataView(e.bytes.buffer).getUint32(tab - BASE, true), e.labels.get('f:L'));
  assert.ok(e.baseFree);
  // the same code with the host function in jal reach: ld relaxes the call, and the code is tied to its base
  const near = assemble(f, { base: BASE, syms: { host: BASE + 0x10000 } });
  assert.equal(near.calls.jal, 1);
  assert.equal(near.baseFree, false);
});

test('errors: unknown labels, out-of-range jumps, addresses near 0', () => {
  assert.throws(() => assemble([{ name: 'f', code: [{ op: 'j', target: 'nowhere' }] }], { base: BASE }), /no label nowhere/);
  const far: Func = { name: 'f', code: [{ op: 'jal', rd: 5, target: 'L' }, ...Array.from({ length: 1100 }, () => ({ op: 'lui', rd: 10, imm: 1 })), { label: 'L' }, { op: 'ret' }] };
  assert.doesNotThrow(() => assemble([far], { base: BASE }));
  assert.throws(() => assemble([{ name: 'f', code: [{ op: 'ret' }] }], { base: 0x1000 }), /near address 0/);
});

test('code in the upper half of the address space: addresses stay unsigned (PR #5 review)', () => {
  const one = assemble([{ name: 'f', code: [{ op: 'ret' }] }], { base: 0x90000000 });
  assert.deepEqual([...one.bytes], [0x82, 0x80, 0, 0]);
  assert.equal(one.symbols.get('f'), 0x90000000);
  // two functions and a jump table after them, across 2 GiB: every address is the unsigned one
  const f: Func[] = [
    { name: 'f', code: [{ op: 'lla', rd: X.a0, sym: 'tab' }, { label: 'L' }, { op: 'call', sym: 'g' }, { op: 'ret' }], tables: [{ name: 'tab', labels: ['L'] }] },
    { name: 'g', code: [{ op: 'ret' }] },
  ];
  const e = assemble(f, { base: 0x7ffffff8 });
  assert.equal(e.symbols.get('f'), 0x7ffffff8);
  assert.ok(e.symbols.get('g')! > 0x80000000);
  const tab = e.symbols.get('tab')!;
  assert.ok(tab > e.symbols.get('g')! && tab % 4 === 0);
  assert.equal(new DataView(e.bytes.buffer).getUint32(tab - e.base, true), e.labels.get('f:L'));
});

test('a table of functions: their addresses, after the jump tables, and a relocation for each', () => {
  const funcs: Func[] = [
    { name: 'f', code: [{ op: 'lla', rd: X.a0, sym: 'code' }, { label: 'L' }, { op: 'ret' }], tables: [{ name: 'tab', labels: ['L'] }] },
    { name: 'g', code: [{ op: 'ret' }] },
  ];
  const tables = [{ name: 'code', funcs: ['g', 'f', 'g'] }];
  for (const rvc of [true, false]) {
    const e = assemble(funcs, { base: BASE, rvc, tables }), at = e.symbols.get('code')!, dv = new DataView(e.bytes.buffer);
    assert.equal(at, e.symbols.get('tab')! + 4);
    assert.deepEqual([0, 4, 8].map(k => dv.getUint32(at - e.base + k, true)), ['g', 'f', 'g'].map(n => e.symbols.get(n)));
    assert.deepEqual(e.relocs.filter(r => r.at >= at - e.base), ['g', 'f', 'g'].map((n, k) => ({ at: at - e.base + 4 * k, kind: 'abs32', sym: null, addend: e.symbols.get(n)! - e.base })));
    assert.equal(e.tableBytes, 16);
  }
  assert.match(printAs(funcs, { tables }), /\.section \.rodata\.code,"a",@progbits\n\t\.balign 4\n\t\.globl code\ncode:\n\t\.word g\n\t\.word f\n\t\.word g\n$/);
  assert.throws(() => assemble(funcs, { base: BASE, tables: [{ name: 'code', funcs: ['h'] }] }), /no function h for table code/);
});
