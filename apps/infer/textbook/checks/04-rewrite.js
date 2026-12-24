// checks/04-rewrite.js: Chapter 4's numbers, listings of the IR and examples, recomputed.
const { assert, says: S, near } = require('./_text.js'), says = S('04-rewrite');
const P = require('book:lib/pictures'), { readModel } = require('book:lib/onnx4'), E = require('book:lib/engine4'), I = require('book:lib/ir4'), R = require('book:lib/rewrite'), T = require('book:lib/testing4'), { WRONG } = require('book:lib/wrongrules'), M = require('book:lib/measured'), W = M.rewrite, { tensor } = require('book:lib/tensor');
const fresh = () => E.importGraph(readModel(P.onnx()).graph), fn = fresh();
for (const [k, r] of [['nothing', [0, 0]], ['one pixel down', [1, 0]], ['one pixel up', [-1, 0]], ['one pixel right', [0, 1]], ['one pixel left', [0, -1]], ['one pixel right and down', [1, 1]]]) { const m = W.moved.find((x) => x[0] === r[0] && x[1] === r[1]); says(`| ${k} | ${m[2]} | ${m[3]} |`); }
assert.equal(Object.values(readModel(P.onnx()).graph.weights).reduce((n, t) => n + t.data.length, 0) - 2 - 2 * 72, 9187); says('9,187 weights');       // without mean, std and the running statistics, as PyTorch counts
// §4.1: the example of Figure 4.1, and the exercise
{ const x = tensor([1, 1, 3, 3], Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9)), w = tensor([1, 1, 2, 2], Float32Array.of(1, 0, 0, -1)), y = I.MEANING.conv([x, w], { stride: 1, pad: 1 }); assert.deepEqual(y.shape, [1, 1, 4, 4]); assert.equal(y.data[0], -1); assert.equal(y.data[6], -4); assert.deepEqual(I.TYPE.conv([[1, 8, 32, 32], [16, 8, 3, 3]], { stride: 2, pad: 1 }), [1, 16, 16, 16]); near(16 * 256 * 8 * 9, 295000, 0.001, 'about'); }
assert.equal(W.same.vsTorch.toFixed(6), '0.000015'); says('agrees with PyTorch to 0.000015'); says(`${(W.total.before / 1e6).toFixed(1)} ms`); near(W.total.before / M.engine.run.engine2, 1600, 0.06, 'times as long');
// §4.2: the printed end of the network
{ const lines = I.print(fn, { weights: false, width: 34 }).split('\n').slice(-18, -2); lines.forEach((l) => says(l.trim().replace(/ *: f32.*/, ''))); }
assert.equal(fn.values('conv').length, 6); assert.equal(fn.values('norm').length, 6); assert.equal(fn.values('transpose').length, 5); { const v = fn.values('relu')[0]; assert.equal(v.uses.length, 2); }
// §4.4: what fires
{ const g = fresh(), l = R.trace(g); assert.equal(l.length, 22); says('all 22'); assert.equal(R.trace(fresh(), Infinity, [R.transposes]).length, 4); assert.equal(R.ops(g), 33); says('| operations | 38 | 33 |', '| steps in the plan | 38 | 32 |'); assert.equal(E.planOf(g).steps.length, 32); const t = I.print(g, { weights: false }); for (const s of ['%147 = mul %picture, weight', '%149 = add %147, weight', '%84 = reshape %149 shape=[1,1,32,32]', '%116 = conv %84, weight']) { assert(t.includes(s), s); says(s); } }
// §4.5: the wrong rules
{ const h = T.hunt(WRONG['add-past-conv'], { tries: 200 }); assert.equal(h.seed, 29); says('network 29 shows'); const q = T.hunt(WRONG['mul-into-matmul, first version'], { tries: 200 }); assert.equal(q.seed, 189); says('Random network 189', q.message); }
for (const s of Object.values(R.SETS)) for (const n of s.names) assert.equal(T.hunt(R.only(s, n), { tries: 150 }).seed, null, n);
// §4.6
{ const g = (m, v, s, h) => [s / Math.sqrt(v), h - s / Math.sqrt(v) * m], [a, b] = g(3, 4, 0.5, 0.1); near(a, 0.25, 1e-9); near(b, -0.65, 1e-9); near(a * 5 + b, 0.6, 1e-9); near((5 - 3) / 2 * 0.5 + 0.1, 0.6, 1e-9); const [c, d] = g(-2, 9, 1.5, 1); near(c, 0.5, 1e-9); near(d, 2, 1e-9); near(c * 4 + d, 4, 1e-9); }
// §4.7: the rule that never ends
{ const { tk, Net } = I, loop = tk.pass('loop').rules(tk.rules('l', Net).rule('div').match('div(x, c@weight)').to(({ x, c }, b) => b.mul(x, b.div(b.weight({ value: R.scalar(1) }), c)))), g = fresh(); assert.throws(() => g.apply(loop), /fired 10000 times/); }
// §4.9: the table
{ const prod = (p) => p.conv + p.matmul, a = W.profile.before, b = W.profile.after, ms = (x) => (x / 1e6); says(`| time in convolutions and matrix products | ${ms(prod(a)).toFixed(1)} ms | ${ms(prod(b)).toFixed(1)} ms |`, `| time in everything else | ${ms(a.sum - prod(a)).toFixed(2)} ms | ${ms(b.sum - prod(b)).toFixed(2)} ms |`); near((a.sum - prod(a) - b.sum + prod(b)) / (a.sum - prod(a)), 0.2, 0.1, 'a fifth'); near((a.sum - prod(a)) / a.sum, 0.03, 0.12, '3 %'); assert.equal(Math.round(W.before.bytes / 1024), 800); assert.equal(Math.round(W.after.bytes / 1024), 700); says('| 800 KB | 700 KB |'); assert(W.same.worst < 2e-5 && W.same.right === 352); assert.equal(Math.round(W.optimizeMs), 3); }
console.log('checks/04-rewrite.js: ok');
