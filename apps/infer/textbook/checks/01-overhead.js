// checks/01-overhead.js: the numbers Chapter 1 reasons with, recomputed from the code or from the recorded measurements.
const { assert, says: S } = require('./_text.js'), says = S('01-overhead');
const M = require('book:lib/measured'), D = require('book:lib/digits'), E = require('book:lib/eager'), H = require('book:lib/byhand'), T = require('book:lib/tensor'), B = require('book:lib/bench'), K = require('book:lib/kernels');
const us = (ns, d) => (ns / 1000).toFixed(d);

// the network: sizes, FLOP, accuracy, and agreement of all versions
const w = Object.values(D.weights).reduce((n, t) => n + t.data.length, 0); assert.equal(w, 2410); says('2,410 numbers', '9.4 KB'); assert.equal((4 * w / 1024).toFixed(1), '9.4');
const flop = [2 * 64 * 32, 32, 32, 2 * 32 * 10, 10]; assert.deepEqual(flop, [4096, 32, 32, 640, 10]); assert.equal(flop.reduce((a, b) => a + b), 4810); says('4,810 of them', '4,810 arithmetic operations');
const e = E.model(D.weights), h = H.specialize(D.weights), wa = H.wasm(D.weights), y = new Float32Array(10); let ok = 0, worst = 0;
for (let i = 0; i < D.count; i++) {
  const s = e(D.image(i)); ok += T.argmax(s) === D.labels[i];
  h(D.image(i).data, y); assert.deepEqual([...y], [...s.data]); wa(D.image(i).data, y); assert.deepEqual([...y], [...s.data]);
  for (let j = 0; j < 10; j++) worst = Math.max(worst, Math.abs(s.data[j] - D.torchScores[10 * i + j]));
}
assert.equal(ok, 347); assert(worst < 6e-6 && worst > 5e-6, worst); says('347 of the 360', 'agree to five decimals', 'one of the 13 it gets wrong');
assert.equal(D.labels[3], 9); assert.equal(T.argmax(e(D.image(3))), 3); assert.equal(D.labels[7], 4); assert.equal(T.argmax(e(D.image(7))), 4);
{ const o = T.zeros([1, 3]); K.matmul(o, T.from([1, 2], [1, 2]), T.from([2, 3], [1, 0, 2, 3, 1, 0])); assert.deepEqual([...o.data], [7, 2, 2]); const e = T.zeros([1, 2]); K.matmul(e, T.from([1, 3], [2, 1, 0]), T.from([3, 2], [1, 1, 0, 4, 5, 5])); assert.deepEqual([...e.data], [2, 6]); }
assert.throws(() => E.call('matmul', T.zeros([1, 64]), T.zeros([32, 10])), /matmul/);

// §1.2 and §1.3
const add = Object.fromEntries(M.torchAdd); says(`${us(add[1], 2)} µs. Adding two tensors of 256 elements`, `takes ${us(add[256], 2)} µs. The 255`);
says(`The first takes ${(M.warm.eager[0][1] / 1e6).toFixed(2)} ms`); assert(M.warm.eager[0][1] / M.single.eager.median > 100);
assert.equal(Math.round(100 * (1 - 0.99 ** 100)), 63); says('about 63 %');
assert.equal(M.gc.byhand.events, 0); assert.equal(Math.round(M.gc.eager.requests / M.gc.eager.events / 10) * 10, 390);
assert.equal(Math.round(M.gc.eager.medianUs * 1000 / M.single.eager.median), 17);

// §1.4: the two lines, and the steps taken away
const p = B.fitLine(M.torchBatch), j = B.fitLine(M.batch);
says(`${us(p.a, 1)} µs | ${us(p.b, 3)} µs | ${Math.round(100 * p.a / (p.a + p.b))} %`, `${us(j.a, 1)} µs | ${us(j.b, 1)} µs | ${Math.round(100 * j.a / (j.a + j.b))} %`);
assert.equal(Math.round(j.b / p.b / 10) * 10, 180); assert.equal(Math.round(p.a / p.b), 118);
const st = M.steps; for (const k of ['eager', 'noalloc', 'kernels', 'byhand']) says(`${us(st[k], 2)} µs`);
says(us(st.eager - st.noalloc, 2) + ' µs', us(st.noalloc - st.kernels, 2) + ' µs', us(st.kernels - st.byhand, 2) + ' µs'); assert.equal(Math.round(100 * (st.eager - st.byhand) / st.eager), 15);
{ const t = Object.fromEntries(M.torchBatch); assert.equal(Math.round(t[256] / t[1]), 3); }
{ const f = B.fitLine([1, 2, 4, 8].map((x) => [x, 3 + 0.5 * x])); assert(Math.abs(f.a - 3) < 1e-9 && Math.abs(f.b - 0.5) < 1e-9); }

// the speeds of §1.6: P is WebAssembly's limit, and PyTorch's own kernels are above it
says(`${M.peak.toFixed(1)} GFLOP/s`, '0.48 GFLOP/s', '87 GFLOP/s'); assert.equal((4810 / j.b).toFixed(2), '0.48'); assert.equal(Math.round(M.peak / (4810 / j.b)), 63); assert.equal(Math.round(4810 / p.b), 87); assert(4810 / st.wasm < M.peak);

// §1.6
for (const [t, v] of [[st.eager, '11.6'], [st.byhand, '9.9'], [M.torchNet.median, '6.2'], [M.ortNet.median, '4.9']]) { assert.equal(us(t, 1), v); says(`| ${v} µs | ${(4810 / t).toFixed(1)} GFLOP/s |`); }
says(`| ${us(st.wasm, 2)} µs | ${(4810 / st.wasm).toFixed(1)} GFLOP/s |`); assert.equal(Math.round(M.torchNet.median / st.wasm), 24); assert.equal(Math.round(st.eager / st.wasm), 45);
assert.equal(Math.round(M.build.firstMs), 40); assert.equal(us(M.torchNet.median - st.wasm, 1), '5.9'); assert.equal(Math.round(M.build.firstMs * 1e6 / (M.torchNet.median - st.wasm) / 100) * 100, 6800); says('about 6,800 requests');
console.log('checks/01-overhead.js: ok');
