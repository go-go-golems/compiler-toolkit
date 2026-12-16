// checks/02-bench.js — the claims of Chapter 2, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine'), P = require('book:lib/programs');
const CTK = require('book:lib/ctk'), { toSSA, midText } = require('book:lib/ssa'), { differential, pairs } = require('book:lib/diff');
const { inspect } = require('book:lib/inspect');
const md = fs.readFileSync(path.join(__dirname, '../chapters/02-bench.md'), 'utf8');
const { tk } = CTK;
// the wat listings are the programs the chapter runs
assert.deepStrictEqual([...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]), [P.priority, P.sum, P.clamp, P.total]);
// §2.2 and §2.3: the Mid printed in the text is what the toolkit prints
const midOf = (src) => String(CTK.lift(wat(src)).ir.fn('f0'));
for (const src of [P.priority, P.sum, P.total]) assert.ok(md.includes('```text\n' + midOf(src) + '\n```'), 'a Mid listing differs from the toolkit');
// §2.4: lib/ssa.js prints the toolkit's text for priority and clamp; clamp: 14 instructions + end, 4 values and a return
for (const src of [P.priority, P.clamp]) assert.strictEqual(midText(toSSA(decode(wat(src)))), midOf(src));
const cl = toSSA(decode(wat(P.clamp)));
assert.strictEqual(cl.steps.length, 14); assert.strictEqual(cl.lines.length, 5); assert.strictEqual(cl.steps[6].op, 'local.set 3'); assert.strictEqual(cl.steps[6].emitted, cl.steps[5].emitted);
// §2.5: run sum on Mid's interpreter; 2,169 inputs on three engines, no disagreement; lt_s wrong on 1,068, first (0, 2^31)
assert.deepStrictEqual(CTK.lift(wat(P.sum)).ir.run('f0', [10]), [55]);
const inputs = pairs(); assert.strictEqual(inputs.length, 2169);
assert.strictEqual(differential(wat(P.priority), 'priority', inputs).disagreements.length, 0);
const bad = wat(P.priority.replace('i32.lt_u', 'i32.lt_s'));
assert.strictEqual(differential(bad, 'priority', inputs).disagreements.length, 0, 'engines agree on the wrong program');
const wrong = inputs.filter(([a, b]) => { const m = new Machine(decode(bad), {}); m.call('priority', [a, b]); m.run(); return (m.result >>> 0) !== Math.min(a, b); });
assert.strictEqual(wrong.length, 1068); assert.deepStrictEqual(wrong[0], [0, 2147483648]);
// §2.6: fold and dce; the folded constant's history and trace; one static load in total
const Calc = tk.ir('calc').use(tk.frag.cfg, tk.frag.ssa).op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value }).op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });
const mod = Calc.module(); mod.fn('answer', [], (b) => b.ret(b.add(b.const(40), b.const(2))));
assert.deepStrictEqual(mod.run('answer', []), 42);
mod.apply(tk.seq(tk.std.fold, tk.std.dce));
assert.deepStrictEqual(mod.run('answer', []), 42);
const k = mod.fn('answer').values()[0];
assert.strictEqual(String(k), '%3 = const 42'); assert.deepStrictEqual(k.history(), ['created by fold']);
assert.strictEqual(k.trace().rows.length, 2);
const loads = []; const c0 = CTK.lift(wat(P.total)); c0.ir.apply(tk.pass('count-loads').each((v) => { if (v.is('i32.load')) loads.push(String(v)); }));
assert.deepStrictEqual(loads, ['%6 = i32.load %5 align=4']);
// §2.7: counters for n = 0…8; 15 values before, 40 after; loop head on the teaching machine = loop1 counter
for (let n = 0; n <= 8; n++) {
  const c = CTK.lift(wat(P.total)); const before = c.ir.fn('f0').values().length;
  const layout = CTK.profileMid(c.ir, c.module, { mode: 'blocks' }); const after = c.ir.fn('f0').values().length;
  const inst = CTK.instantiate(c, () => undefined), res = inst.invoke('total', [16, n])[0];
  const mem = inst.export('memory').value, prof = CTK.readProfile(layout, mem.u8.subarray(layout.base, layout.base + layout.bytes));
  const cnt = Object.fromEntries(layout.blocks.map((b) => [b.name, (prof.blocks.find((x) => x.block === b.name) || { count: 0 }).count]));
  assert.deepStrictEqual(cnt, { entry: 1, loop1: n + 1, next2: n, end3: 1 }, `n = ${n}`);
  assert.deepStrictEqual([before, after], [15, 40]);
  const m = new Machine(decode(wat(P.total)), {}); m.call('total', [16, n]); let heads = 0; while (m.running) { const e = m.step(); if (e.pc === 2) heads++; }
  assert.strictEqual(heads, n + 1); assert.strictEqual(res, m.result);
}
// §2.8: provenance of sum's arithmetic: i32.add at 0x31, i32.sub at 0x38, matching lib/wat.js's map
const { bytes, map } = wat.withMap(P.sum), f = CTK.lift(bytes).ir.fn('f0');
const at = (op) => '0x' + map.funcs[0].instrs.find((i) => i.op === op).at.toString(16);
assert.strictEqual(at('i32.add'), '0x31'); assert.strictEqual(at('i32.sub'), '0x38');
assert.strictEqual(f.values().find((v) => String(v).startsWith('%4 = i32.add')).loc.where, 'f0@0x31');
assert.strictEqual(f.values().find((v) => String(v).startsWith('%6 = i32.sub')).loc.where, 'f0@0x38');
// §2.9: the inspector agrees with itself on total(16, 3) = 21, instrumented
const r = inspect(P.total, 'total', [16, 3], { instrument: true });
assert.deepStrictEqual(r.results, [21, 21, 21]); assert.ok(r.lines.some((l) => l.how === 'created by user'));
console.log('checks/02-bench.js: ok');
// revision: the counter page is at 65,536; the instrumented listing uses offsets; fuel (Chapter 6) is a global
{ const c = CTK.lift(wat(P.total)); const L = CTK.profileMid(c.ir, c.module, { mode: 'blocks' });
  assert.strictEqual(L.base, 65536); assert.ok(String(c.ir.fn('f0')).includes('offset=16')); }
assert.ok(fs.readFileSync(path.join(__dirname, '../lib/meter-06.js'), 'utf8').includes('(global $fuel (mut i32)'));
console.log('checks/02-bench.js: revision ok');
