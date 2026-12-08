// far.test.ts — branches beyond jal's ±1 MiB (asm.ts, AsmOptions.farScratch): a function of more than 1 MiB whose
// conditional branches (both directions, compressible and not, taken and not), jumps and a jal with a link cross it,
// run on the emulator. Without farScratch the same code is an error, as with gas and ld; with it, the scratch must not
// be live at a far branch's target. (CTK-011: SQLite's sqlite3VdbeExec is more than 1.1 MB of RV32 code.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Machine, assemble, X, type Line } from '@go-go-golems/rv32';

const base = 0x48000000;
// 4-byte instructions that are never executed: 300,000 of them is 1.2 MB, more than jal's reach
const filler = (n: number): Line[] => Array.from({ length: n }, () => ({ op: 'addi', rd: X.t0, rs1: X.t0, imm: 100 }));

/**
 * main: a0 = 1, then far branches: bltu forward (taken, not compressible) → FWD: +10; beqz a0 backward (not taken,
 * c.beqz-eligible); j backward → BACK: +100; beqz a2 forward (taken, eligible) → FWD2: +1000; jal ra backward (far, with
 * a link) → SUB: +5, ret; then return 1116. Every crossing is over the filler.
 */
const program = (fill: number): Line[] => [
  { op: 'mv', rd: X.t3, rs1: X.ra },
  { op: 'li', rd: X.a0, imm: 1 },
  { op: 'li', rd: X.a1, imm: 2 },
  { op: 'bltu', rs1: X.a0, rs2: X.a1, target: 'FWD' },
  { op: 'li', rd: X.a0, imm: -1 },
  { op: 'ret' },
  { label: 'SUB' },
  { op: 'addi', rd: X.a0, rs1: X.a0, imm: 5 },
  { op: 'ret' },
  { label: 'BACK' },
  { op: 'addi', rd: X.a0, rs1: X.a0, imm: 100 },
  { op: 'li', rd: X.a2, imm: 0 },
  { op: 'beqz', rs1: X.a2, target: 'FWD2' },
  { op: 'li', rd: X.a0, imm: -2 },
  { op: 'ret' },
  ...filler(fill),
  { label: 'FWD' },
  { op: 'addi', rd: X.a0, rs1: X.a0, imm: 10 },
  { op: 'beqz', rs1: X.a0, target: 'BACK' },
  { op: 'j', target: 'BACK' },
  { label: 'FWD2' },
  { op: 'addi', rd: X.a0, rs1: X.a0, imm: 1000 },
  { op: 'jal', rd: X.ra, target: 'SUB' },
  { op: 'mv', rd: X.ra, rs1: X.t3 },
  { op: 'ret' },
];

const run = (bytes: Uint8Array, entry: number): number => {
  const m = new Machine();
  m.map('code', base, bytes, 'rx');
  m.map('stack', 0x4ff00000, 0x1000, 'rw');
  const r = m.call(entry, [], { sp: 0x4ff01000 });
  assert.equal(r.reason, 'return');
  return r.a0;
};

for (const rvc of [true, false]) {
  test(`far branches across a function of more than 1 MiB (rvc ${rvc})`, () => {
    const fns = [{ name: 'main', code: program(300_000) }];
    assert.throws(() => assemble(fns, { base, rvc }), /out of range/);
    const e = assemble(fns, { base, rvc, farScratch: X.t5 });
    assert.ok(e.text > 1 << 20, `${e.text} bytes`);
    // bltu, beqz a0 (backward), j, beqz a2, jal: five far forms
    assert.equal(e.branches.far, 5);
    assert.equal(run(e.bytes, base), 1116);
  });

  test(`farScratch changes nothing below jal's reach (rvc ${rvc})`, () => {
    const fns = [{ name: 'main', code: program(1000) }];
    const a = assemble(fns, { base, rvc });
    const b = assemble(fns, { base, rvc, farScratch: X.t5 });
    assert.deepEqual(b.bytes, a.bytes);
    assert.equal(b.branches.far, 0);
    assert.equal(run(b.bytes, base), 1116);
  });
}

test('the scratch must not be live at a far branch target', () => {
  // FAR reads t5 before writing it: a far branch there would hand it the jump's address
  const code: Line[] = [
    { op: 'li', rd: X.t5, imm: 7 },
    { op: 'beqz', rs1: X.a0, target: 'FAR' },
    { op: 'ret' },
    ...filler(300_000),
    { label: 'FAR' },
    { op: 'mv', rd: X.a0, rs1: X.t5 },
    { op: 'ret' },
  ];
  assert.throws(() => assemble([{ name: 'f', code }], { base, farScratch: X.t5 }), /a far branch to FAR would overwrite t5, which is live there/);
  // another scratch register is fine
  assert.equal(assemble([{ name: 'f', code }], { base, farScratch: X.t6 }).branches.far, 1);
  // and a near branch to such a label is not a far branch
  const near: Line[] = [...code.slice(0, 3), ...filler(10), ...code.slice(-3)];
  assert.equal(assemble([{ name: 'f', code: near }], { base, farScratch: X.t5 }).branches.far, 0);
});
