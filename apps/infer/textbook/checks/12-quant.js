// checks/12-quant.js: the formats, the rounding, the scales, the inserted operations, and the tables of Chapter 12.
const { assert, says: S, near } = require('./_text.js'), says = S('12-quant');
const F = require('book:lib/formats'), Q = require('book:lib/quant'), T = require('book:lib/quanttest'), I = require('book:lib/ir4'), { network } = require('book:lib/network'), P = require('book:lib/pictures'), input = (i) => P.picture(i), D = require('book:lib/measured').quant, { rng } = require('book:lib/testing'), E7 = require('book:lib/engine7');
// §12.1: toFormat against the typed arrays of the machine (fp32) and DataView's half floats, where there are any
{ const r = rng(1), f = new Float32Array(1); for (let i = 0; i < 20000; i++) { const x = (r() - 0.5) * 2 ** Math.floor(r() * 60 - 30); f[0] = x; assert.equal(F.toFormat(x, 8, 23), f[0]); }
  if (Math.f16round) for (let i = 0; i < 20000; i++) { const x = (r() - 0.5) * 2 ** Math.floor(r() * 44 - 26); assert.equal(F.f16(x), Math.f16round(x), String(x)); }
  assert.equal(F.largest(F.FORMATS.f16), 65504); says('65,504'); near(F.largest(F.FORMATS.bf16), 3.4e38, 0.01, 'bf16'); assert.equal(F.f16(70000), Infinity); assert.equal(F.f16(1000.5), 1000.5); assert.equal(F.f16(1000.2), 1000); assert.equal(F.bf16(1001.9), 1000); assert.equal(F.bf16(1002.1), 1004); assert.equal(F.bf16(996.1), 996); says('999.5 and 1,000.5, and 996 and 1,004'); near(2 ** -7, 0.008, 0.03, 'step bf16'); near(2 ** -10, 0.001, 0.03, 'step fp16'); near(2 ** -23, 1e-7, 0.2, 'step fp32'); }
assert(D.base360.right === D.formats.f16.right && D.base360.right === D.formats.bf16.right); says('Sixteen bits are enough');
{ let top = 0; const fn = network(); for (const i of [0, 1, 2, 3, 4, 5]) for (const [v, t] of I.interpret(fn, [input(i)])) if (!v.is?.('weight')) for (const x of t.data) top = Math.max(top, Math.abs(x)); assert(top > 20 && top < 60.4, `largest ${top}`); says('the largest one is 60, over all test pictures'); }   // 60.30 over all 360, found once by a longer run
// §12.2
assert.deepEqual([0.3, -1.25, 2.7].map((x) => Q.quantize(x, 0.02)), [15, -62, 127]); near(6.35 / 127, 0.05, 1e-9, 'scale'); near(6.35 / 7, 0.91, 0.01, 'scale 4'); near(6.35 / 14, 0.45, 0.01, 'half'); says('You should get 0.05 and 0.025, and then 0.91 and 0.45.');
{ const r = rng(2); for (let i = 0; i < 5000; i++) { const b = 2 + Math.floor(r() * 7), s = r() + 0.01, x = (r() - 0.5) * 2 * Q.limit(b) * s; assert(Math.abs(Q.quantize(x, s, b) * s - x) <= s / 2 + 1e-9); assert(Math.abs(Q.quantize(x * 3, s, b)) <= Q.limit(b)); } }
// §12.3: figure and methods
{ const h = D.hist, c = h.curve.map((q) => q.e.reduce((a, b) => (b[1] < a[1] ? b : a))[0] / h.max); assert(c[2] < 0.5 && c[1] > c[2] && c[0] > c[1]); assert(h.zeros > 0.4 && h.zeros < 0.5); says('Almost half of them are exactly zero', 'less than half of the largest number'); }
{ const h = Q.histogram([Float32Array.from({ length: 1000 }, (_, i) => i / 100)]); near(h.max, 9.99, 1e-6, 'max'); assert.equal(h.count.reduce((a, b) => a + b, 0), 1000); assert(Q.CALIBRATE.percentile(h, 8, 0.5) > 4.9 && Q.CALIBRATE.percentile(h, 8, 0.5) < 5.1); }
// §12.4
{ const lo = Math.min(...D.channels), hi = Math.max(...D.channels); assert(hi / lo > 1.7 && hi / lo < 2.2); }
// §12.5: rows of the table in the order in which the text uses them
[[0, 8, 'mse', true], [3, 8, 'max', false], [4, 6, 'mse', true], [7, 6, 'max', false], [8, 5, 'mse', true], [11, 5, 'max', false], [12, 4, 'mse', true], [15, 4, 'max', false], [16, 3, 'mse', true], [19, 3, 'max', false]].forEach(([i, bits, method, per]) => { const t = D.table[i]; assert.deepEqual([t.bits, t.method, t.perChannel], [bits, method, per], `row ${i}`); });
{ const r = T.judge(T.engine({ bits: 4 })); assert.equal(r.right, D.table[12].right); near(r.error, D.table[12].error, 1e-3, 'error with 4 bits'); assert(D.table[0].error < 0.035 && D.table[0].error > 0.025); assert(D.table[0].right - D.base.right <= 2 && D.table[0].right >= D.base.right); }
{ const e = [0, 4, 8, 12, 16].map((i) => D.table[i].error); assert(e.every((x, i) => !i || x > e[i - 1])); }
// §12.6
{ const L = D.layers, worst = L.reduce((a, b) => (b.only.error > a.only.error ? b : a)); assert.equal(worst.name, 'matrix product 3'); assert(L[8].saved.right > D.table[12].right); assert.equal(network().values().filter(Q.heavy)[8].arg(1).value.data.length, 320); }
// §12.7: the interpreter and the engine agree on the quantized network, and the types are checked
{ const fn = network(), q = Q.quantized(fn, { bits: 8, seen: T.seenFor(fn) }), run = E7.build(q); for (let i = 0; i < 3; i++) { const y = run(input(i).data), w = I.interpret(q, [input(i)]).get(I.resultOf(q)).data; let d = 0, m = 0; w.forEach((v, j) => { d = Math.max(d, Math.abs(v - y[j])); m = Math.max(m, Math.abs(v)); }); assert(d < 0.12 * m, `${d} of ${m}`); } Q.verifyElements(q); assert.equal(I.elementOf(q.values().find((v) => v.is('quantize'))), 'i8');
  const bad = I.Net.module().fn('bad', ['x'], (b, x) => { b.ret(b.add(x, b.quantize(x, b.weight({ value: { shape: [], data: Float32Array.of(1) } }), { bits: 8, axis: null }))); }); assert.throws(() => Q.verifyElements(bad), /add takes i8 as input 1/); }
console.log('checks/12-quant.js: ok');
