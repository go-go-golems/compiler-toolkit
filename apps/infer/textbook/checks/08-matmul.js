// checks/08-matmul.js: the arithmetic of the tiles, the packed layout, the GPU model and the template of Chapter 8.
const { assert, says: S, near } = require('./_text.js'), says = S('08-matmul');
const M = require('book:lib/measured'), { pack, template, text } = require('book:lib/matmul'), { nest } = require('book:lib/loops'), { run } = require('book:lib/looprun'), I = require('book:lib/ir4'), { randomTensor } = require('book:lib/netlang'), { simulate, K } = require('book:lib/gpumodel'), F = require('book:lib/fuse');
const num = (n) => n.toLocaleString('en');
// §8.2 and §8.3
{ near(M.peak, 30, 0.02); const mem = M.read.at(-1)[1]; assert.equal(M.read[2][0], 262144); assert.equal(M.read[7][0], 1 << 24); near(0.5 * mem, 13, 0.03); const I2 = 64 / 72; assert.equal(4 * (16 + 2), 72); near(I2, 0.9, 0.02); near(I2 * mem, 23, 0.02); const I3 = 64 / 48; assert.equal(4 * (4 + 8), 48); near(I3, 1.3, 0.03); says('48 bytes, 64 operations and 1.3'); }
// §8.4
assert.equal(8 + 4 + 2, 14); assert.equal(4 * 2, 8);
// §8.5: the cache of the machine; packed weights give the same product, with vector loads
assert.equal(48 * 1024 / 12 / 64, 64); assert.equal(64 * 64, 4096); assert.equal(1024 * 4, 4096);
for (const [m, k, n, C] of [[5, 7, 40, 16], [6, 9, 12, 4], [4, 5, 21, 8]]) { const a = randomTensor([m, k], 1), b = randomTensor([k, n], 2), p = pack(b, C), t = nest(text(C), { y: [m, n], a: [m, k], p: p.shape }, `jj:${C} ii:2 k i:unroll j:vector`), y = run(t, { y: new Float32Array(m * n), a: a.data, p: p.data }), w = I.MEANING.matmul([a, b]).data; assert(w.every((v, i) => Math.abs(v - y[i]) < 1e-5)); const gather = JSON.stringify(t.body).includes('"gather"'); assert(!gather); }
// §8.7
{ const a = randomTensor([64, 64], 1), b = randomTensor([64, 64], 2), w = I.MEANING.matmul([a, b]).data, go = (k, o) => { const y = new Float32Array(4096), t = simulate(k(y), o); assert(w.every((v, i) => Math.abs(v - y[i]) < 1e-4)); return t; }, p = go((y) => K.matmul(a.data, b.data, y, 64, 64, 64), { shape: [16, 4], groups: [4, 16] }), q = go((y) => K.matmulTiled(a.data, b.data, y, 64, 64, 64, 16), { shape: [16, 16], groups: [4, 4] }); says(`| one thread per result | ${num(p.lines)} | ${num(p.steps)} |`, `| ${num(q.lines)} | ${num(q.steps)} |`); near(p.lines / q.lines, 14, 0.03, 'a fourteenth'); for (const n of ['matmul in tiles 41 x 37 x 29', 'matmul in tiles 64 x 64 x 64', 'generated convolution, Chapter 6']) assert(M.gpu.kernels[n].ok, n); }
near(1979000 / 2, 990000, 0.001); assert.equal(4 * 4 * 4, 64);
// §8.6: the template keeps the answers of the network
{ const Pi = require('book:lib/pictures'), { readModel } = require('book:lib/onnx4'), E4 = require('book:lib/engine4'), R = require('book:lib/rewrite'), E7 = require('book:lib/engine7'), fresh = () => { const f = E4.importGraph(readModel(Pi.onnx()).graph); f.apply(R.optimize); return f; }, p = Pi.picture(9, 0, 0), x = p.data ?? p, w = [...E4.prepare(E4.planOf(fresh()))(x)]; for (const o of [{ R: 2, C: 16 }, { R: 3, C: 8, packed: true }, { R: 2, C: 16, packed: true, block: 8 }]) { const r = E7.build(fresh(), { choose: (k) => (k.heavy?.is('matmul') ? template(o)(k) : E7.byHand(k)) }); assert([...r(x)].every((v, i) => Math.abs(v - w[i]) < 1e-5)); } }
console.log('checks/08-matmul.js: ok');
