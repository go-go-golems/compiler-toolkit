// Gate probe. Compare sparse entry dispatch encodings for an existing Lisp schedule.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { World, bytecodeCompiler, reader } from '@go-go-golems/ctk-common-lisp';

const source = '(values (+ 1 2) (* 3 4))';
const world = new World(), input = reader(world, source);
const { instructions } = bytecodeCompiler(world, input.read()).get('bytecode').functions[0];
input.close();
const entries = [0];
instructions.forEach((op, i) => {
  if (op.op === 'function' || op.op === 'call') entries.push(i + 1);
});

function build(strategy, plan) {
  const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const fn = p.declare('fn0', [], []);
  p.define(fn, b => {
    const c = new MidControl(b);
    const word = n => b['i64.const'](BigInt(n));
    const address = b['i32.const'](0);
    const pc = b['i64.load'](address, { offset: 0, align: 3 });
    const miss = c.label('miss');
    const out = c.label('out', ['i64']);
    const labels = new Map(entries.map(i => [i, c.label('case')]));
    if (strategy === 'switch') {
      const n = entries[entries.length - 1] + 1;
      c.branchOut(b['i64.ge_u'](pc, word(n)), miss);
      b.switch(b['i32.wrap_i64'](pc), Array.from({ length: n }, (_, i) =>
        [i, (labels.get(i) ?? miss).block.to()]), miss.block.to());
    } else {
      for (const i of entries) c.branchOut(b['i64.eq'](pc, word(i)), labels.get(i));
      c.goto(miss);
    }
    c.bind(miss);
    c.goto(out, word(-1));
    for (const [i, label] of labels) {
      c.bind(label);
      c.goto(out, word(i));
    }
    const [result] = c.bind(out);
    b['i64.store'](address, result, { offset: 8, align: 3 });
    b['i64.store'](address, b['i64.mulh_s'](result, pc), { offset: 16, align: 3 });
    c.ret();
  });
  p.exportFunction('fn0', fn);
  const unit = p.finish();
  unit.ir.apply(tk.std.verifySSA).apply(verifyMid);
  plan.run(unit.ir);
  unit.ir.apply(tk.std.verifySSA).apply(verifyMid);
  const bytes = wasmBinary(unit);
  const { exports } = instantiateWeb(bytes);
  const view = new BigInt64Array(exports.memory.buffer);
  const cases = [-1n, ...instructions.map((_, i) => BigInt(i)), 1n << 32n, (1n << 63n) - 1n];
  for (const pc of cases) {
    view[0] = pc;
    exports.fn0();
    const expected = entries.includes(Number(pc)) ? pc : -1n;
    assert.equal(view[1], expected, 'pc ' + pc);
    assert.equal(view[2], (expected * pc) >> 64n, 'high product at pc ' + pc);
  }
  console.log(JSON.stringify({ source, entries, strategy, plan: plan.name, wasmBytes: bytes.length, checks: cases.length }));
}
for (const strategy of ['chain', 'switch']) for (const plan of [mid.baseline, mid.standard]) build(strategy, plan);
