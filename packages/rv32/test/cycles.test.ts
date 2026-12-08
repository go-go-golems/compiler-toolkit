// cycles.test.ts — the P4 cycle model (src/cycles/) gives exactly the counters of the original, gb-riscv32's
// costmodel/rv32p4.js (GBRV-003) with params/p4-v1.json, on the C fixtures: cycles, instructions, the events and
// cycles of every class, predictor and cache counts. The original's counters are in test/fixtures/cycles.json,
// written by the ticket's scripts/02-cycles-vs-costmodel.ts, which runs both side by side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CycleModel, P4_V1, diffCounters, assemble, Machine, X, EV } from '@go-go-golems/rv32';
import { loadProgram, STACK_TOP } from './c-fixture.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/cycles.json', import.meta.url), 'utf8'));
assert.equal(fixture.stack, STACK_TOP);

for (const [name, run] of Object.entries<any>(fixture.runs)) {
  test(`${name}: the counters of the original cost model`, () => {
    const p = loadProgram(run.program, { checks: false });
    const cm = new CycleModel(p.m, P4_V1, { xipEnd: run.xipEnd });
    if (run.stub) cm.stub(p.syms[run.stub.fn]!, (m) => m.ret(m.x[10]! + 1), () => ({ cycles: run.stub.cycles, ins: run.stub.ins }));
    const r = cm.call(p.syms.main!, [], { sp: STACK_TOP, limit: 100e6 });
    assert.equal(r.reason, 'return');
    assert.equal(r.a0, run.a0);
    assert.equal(p.out.length, run.values);
    if (!run.stub && p.host.length) assert.deepEqual(p.out, p.host);
    assert.deepEqual(cm.counters(), run.counters);
    assert.equal(r.cycles, run.counters.cycles);
    assert.equal(r.instret, run.counters.instret);
  });
}

test('the model: classes add up, snapshots subtract, cycle CSR reads the model', () => {
  const base = 0x48000000;
  // a0 = cycles at the end - cycles at the start of a loop of 100 iterations with a load-use stall each
  const e = assemble([{ name: 'main', code: [
    { op: 'csrrs', rd: X.t0, csr: 0xc00, rs1: 0 },
    { op: 'li', rd: X.t1, imm: 100 },
    { label: 'loop' },
    { op: 'lw', rd: X.t2, rs1: X.sp, imm: -4 },
    { op: 'addi', rd: X.t2, rs1: X.t2, imm: 1 },
    { op: 'sw', rs2: X.t2, rs1: X.sp, imm: -4 },
    { op: 'addi', rd: X.t1, rs1: X.t1, imm: -1 },
    { op: 'bnez', rs1: X.t1, target: 'loop' },
    { op: 'csrrs', rd: X.a0, csr: 0xc00, rs1: 0 },
    { op: 'sub', rd: X.a0, rs1: X.a0, rs2: X.t0 },
    { op: 'ret' },
  ] }], { base });
  const m = new Machine({ checks: true }); // the model's call sets up the Machine's checked call frame
  m.map('code', base, e.bytes, 'rx');
  m.map('stack', STACK_TOP - 0x1000, 0x1000, 'rw');
  const cm = new CycleModel(m);
  const a = cm.counters();
  const r = cm.call(base, [], { sp: STACK_TOP });
  const d = diffCounters(cm.counters(), a);
  assert.equal(r.reason, 'return');
  assert.equal(d.instret, 2 + 5 * 100 + 3);
  assert.equal(d.ev['hz.load'], 100); // addi after lw: one cycle each
  assert.equal(d.condBranches, 100);
  let sum = 0;
  for (const k of EV) sum += d.cyc[k]!;
  assert.ok(Math.abs(sum - d.cycles) < 1e-9);
  assert.ok(r.a0 > 500 && r.a0 < d.cycles, `cycle CSR ${r.a0}, model ${d.cycles}`);
});
