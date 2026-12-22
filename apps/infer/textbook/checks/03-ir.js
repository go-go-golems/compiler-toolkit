// checks/03-ir.js: Chapter 3's tables, messages and claims, recomputed.
const { assert, says: S, near } = require('./_text.js'), says = S('03-ir');
const { execFileSync } = require('child_process'), path = require('path');
const I = require('book:lib/ir'), E = require('book:lib/engine3'), E2 = require('book:lib/engine2'), T = require('book:lib/testing'), D = require('book:lib/digits'), M = require('book:lib/measured').ir, { BUGS } = require('book:lib/bugs'), { readModel } = require('book:lib/onnx'), { argmax, tensor } = require('book:lib/tensor');
const root = path.join(__dirname, '..'), cli = (...a) => execFileSync(process.execPath, [root + '/bin/minirt.js', ...a], { cwd: root, encoding: 'utf8' }).trim();
const graph = () => readModel(D.onnx()).graph, fn = E.importGraph(graph());
says(cli('print', 'data/digits.onnx')); says(cli('test', '--graphs', '1000'));

// §3.1: the scores of the wrong engines, computed again
const right = (run) => { let n = 0; for (let i = 0; i < D.count; i++) n += argmax(run(D.image(i)).out) === D.labels[i]; return n; };
const spoil = (f) => { const g = graph(); f(g); const w = E.importGraph(g); I.verify(w); return w; };
const noRelu = spoil((g) => { g.nodes[3].inputs[0] = g.nodes[1].outputs[0]; g.nodes.splice(2, 1); }), noAdd = spoil((g) => { g.outputs[0].name = g.nodes[3].outputs[0]; g.nodes.pop(); });
assert.equal(right(E.compile(fn)), 347); assert.equal(right(E.compile(noRelu)), 338); assert.equal(right(E.compile(noAdd)), 348);
for (const [k, n] of [['relu before add', 347], ['matmul reads row 0', 347], ['matmul stops early', 343]]) assert.equal(right(E.compile(fn, BUGS[k])), n);
says('b2 at the end | 348 |', 'relu(a + b) | 347 |', 'row of the result | 347 |', 'one term too soon | 343 |', 'skips the relu | 338 |');
// §3.5 and §3.9: which check catches which of the six
{ const six = M.six, ref = (f, b) => { let n = 0; for (let i = 0; i < D.count; i++) n += !T.agrees(f, D.image(i), b); return n; };
  assert.equal(ref(fn), 0); assert.equal(ref(noRelu), 0); assert.equal(ref(noAdd), 0); for (const k of ['relu before add', 'matmul stops early', 'matmul reads row 0']) assert.equal(ref(fn, BUGS[k]), six[k].reference);
  says('| relu before add | 360 |', '| matmul stops early | 358 |', '| matmul reads row 0 | 0 |', '| last add left out | 0 |', '| relu left out | 0 |');
  for (const [k, v] of Object.entries(six)) { const c = (n) => (n ? `**${n}**` : n === 0 ? '0' : '–'); says(`| ${k} | ${v.right} | accepts | ${c(v.reference)} | ${c(v.random)} | ${c(v.onnxruntime)} |`); } assert.equal(six['relu left out'].onnxruntime, 360); assert.equal(six['last add left out'].onnxruntime, 360); }
{ const y = I.interpret(fn, [D.image(7)]).get(I.resultOf(fn)); assert.equal(argmax(y), 4); }

{ const K1 = require('book:lib/kernels'), K3 = require('book:lib/kernels3'), a = tensor([2, 3], Float32Array.of(1, 2, 3, 4, 5, 6)), b = tensor([2, 1], Float32Array.of(10, 20)), o = tensor([2, 3]); K1.add(o, a, b); assert.deepEqual([...o.data], [11, 22, 13, 24, 15, 26]); K3.add(o, a, b); assert.deepEqual([...o.data], [11, 12, 13, 24, 25, 26]); assert.deepEqual([...I.MEANING.add([a, b]).data], [11, 12, 13, 24, 25, 26]); }
// §3.3: broadcasting, and the meanings against the kernels
assert.deepEqual(I.broadcast([1, 32], [32]), [1, 32]); assert.deepEqual(I.broadcast([8, 32], [32]), [8, 32]); assert.deepEqual(I.broadcast([2, 3], [2, 1]), [2, 3]); assert.equal(I.broadcast([2, 3], [2]), null);

{ const w = (s) => ({ value: tensor(s) }), chain = (n) => { const g = I.Net.module().fn('t', ['x'], (b, x) => { b.ret(b.matmul(b.add(b.transpose(b.matmul(x, b.weight(w([2, 3])))), b.weight(w([n]))), b.weight(w([4, 1])))); }); g.meta = { inputs: [[4, 2]], output: [3, 1] }; return g; };
  const g = chain(4), t = I.inferTypes(g); assert.deepEqual(g.values().filter((v) => !v.is('ret') && !v.is('weight')).map((v) => t.get(v)), [[4, 3], [3, 4], [3, 4], [3, 1]]); assert.throws(() => I.inferTypes(chain(3)), /cannot add/); }
// §3.8: the messages
for (const v of Object.values(M.importer)) if (v.message) says('`' + v.message + '`');
assert.equal(Object.values(M.importer).filter((v) => v.message).length, 6); assert.equal(Object.values(M.importer).length, 8);
{ const w = E.importGraph(graph()); w.values('matmul')[0].swapArgs(); assert.throws(() => I.verify(w), /cannot multiply \[64,32\] by \[1,64\]/); }
{ const w = E.importGraph(graph()); w.values('add')[0].setArg(0, w.values('relu')[0]); assert.throws(() => I.verify(w), /does not dominate/); }
for (const v of fn.values()) if (!v.is('ret')) assert.equal(v.uses.length, 1);                           // for Chapter 4

// §3.5: rounding
const f = Math.fround; assert.equal(f(f(1e8 + 1) - 1e8), 0); assert.equal(f(f(1e8 - 1e8) + 1), 1); assert.equal(f(1e8 + 8) - 1e8, 8); assert.equal(f(1e8 + 3), 1e8);
{ const x = D.image(37).data, w = D.weights.W1.data; let exact = 0, a = 0, b = 0, size = 0; for (let k = 0; k < 64; k++) { exact += x[k] * w[32 * k]; const t = f(x[k] * w[32 * k]); a = f(a + t); size += Math.abs(t); } for (let k = 63; k >= 0; k--) b = f(b + f(x[k] * w[32 * k]));
  assert.equal(size.toFixed(1), '6.9'); says(exact.toFixed(9), `| ${a.toFixed(9)} | ${Math.abs(a - exact).toFixed(8)} |`, `| ${b.toFixed(9)} | ${Math.abs(b - exact).toFixed(8)} |`); near(Math.abs(a - exact) / exact, 1e-3, 0.1, 'a thousandth'); assert(T.REL * exact < Math.abs(b - exact)); assert(T.distance([a], [exact]) < 1); near(Math.abs(a - exact) / (T.REL * exact), 100, 0.1, 'a factor'); near(Math.abs(b - exact) / (T.REL * exact), 75, 0.05, 'a factor'); }
assert(M.rounding.digitsDistance < 1 / 3 && M.rounding.randomDistance < 1 / 3); { const over = M.rounding.broken.filter(([y, e]) => e / (T.ABS + T.REL * y) >= 100).length / M.rounding.broken.length; assert(over > 0.9, over); }
{ const [y, e] = M.rounding.points.reduce((m, p) => (p[1] / p[0] > m[1] / m[0] ? p : m)); assert(e > T.REL * y); }   // a correct point above the dashed line

// §3.7: the generator makes valid networks, the engine agrees, and every planted bug is found
for (let s = 1; s <= 3000; s++) { const g = T.randomGraph(s); I.verify(g.fn); assert(T.agrees(g.fn, g.x)); const n = g.fn.values().filter((v) => !v.is('ret') && !v.is('weight')).length; assert(n >= 1 && n <= 6); }
for (const [k, b] of Object.entries(BUGS)) { const r = T.search(b, { tries: 400 }); assert(r, `${k} not found`); assert(M.bugs[k].median <= 20); }
assert.equal(Math.max(...Object.keys(BUGS).map((k) => M.bugs[k].max)), 135); says('more than 135'); assert.equal(Object.keys(BUGS).length, 7);
assert.equal(Object.keys(BUGS).filter((k) => M.bugs[k].differ > 0).length, 3); assert.equal(Object.keys(BUGS).filter((k) => M.bugs[k].right !== 347).length, 1); assert.equal(M.bugs['relu before add'].differ, 360);
{ const g = T.randomGraph(19785), d = T.compare(g.fn, g.x, BUGS['old add kernel']); assert.equal(d.value.ref, '%4'); const t = I.print(g.fn).split('\n').map((l) => (l.includes('%4 =') ? l + '    <- first difference' : l)).join('\n'); says(t); }
assert(M.thousandMs > 20 && M.thousandMs < 80);

// §3.9: the same engine file, byte for byte
assert.deepEqual(E.build(readModel(D.onnx())), E2.build(readModel(D.onnx()))); assert.equal(E.build(readModel(D.onnx())).length, 10176); says('10,176 bytes');
console.log('checks/03-ir.js: ok');
