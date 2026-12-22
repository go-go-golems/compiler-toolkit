// measure/ir.js: Chapter 3's numbers → data/ir.json: planted bugs against three kinds of test, rounding differences,
// mistakes in the importer, and the time of a test run.
require('./setup.js');
const fs = require('fs'), path = require('path');
const I = require('book:lib/ir'), E = require('book:lib/engine3'), T = require('book:lib/testing'), D = require('book:lib/digits'), B = require('book:lib/bench'), { readModel } = require('book:lib/onnx'), { BUGS } = require('book:lib/bugs'), { argmax } = require('book:lib/tensor');
const graph = () => readModel(D.onnx()).graph, fn = E.importGraph(graph()), ref = Array.from({ length: D.count }, (_, i) => I.interpret(fn, [D.image(i)]).get(I.resultOf(fn)));
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], right = (run) => ref.reduce((n, _, i) => n + (argmax(run(D.image(i)).out) === D.labels[i]), 0);
const out = { bugs: {}, importer: {} };
for (const [k, b] of Object.entries({ correct: {}, ...BUGS })) {
  const run = E.compile(fn, b), o = { right: right(run), differ: 0 };
  ref.forEach((r, i) => { if (!(T.distance(run(D.image(i)).out.data, r.data) <= 1)) o.differ++; });
  if (k !== 'correct') { const n = []; for (let t = 0; t < 200; t++) n.push(T.search(b, { from: 1 + 2000 * t, tries: 2000 }).seed - 2000 * t); let c = 0; for (let s = 1; s <= 20000; s++) { const g = T.randomGraph(s); if (!T.agrees(g.fn, g.x, b)) c++; } Object.assign(o, { median: med(n), max: Math.max(...n), share: c / 20000 }); }
  out.bugs[k] = o;
}
// mistakes made while importing: what verify() says, and if it says nothing, how the network does
const mistakes = {
  'the operands of the first matmul exchanged': (g) => g.nodes[0].inputs.reverse(),
  'the shape of W1 read in reverse': (g) => g.weights.W1.shape.reverse(),
  'the last element of W1 lost': (g) => { g.weights.W1 = { ...g.weights.W1, data: g.weights.W1.data.slice(0, 2047) }; },
  'b1 and b2 exchanged': (g) => { g.nodes[1].inputs[1] = 'b2'; g.nodes[4].inputs[1] = 'b1'; },
  'the last two operations left out': (g) => { g.outputs[0].name = g.nodes[2].outputs[0]; g.nodes.splice(3); },
  'the relu left out': (g) => { g.nodes[3].inputs[0] = g.nodes[1].outputs[0]; g.nodes.splice(2, 1); },
  'the last add left out': (g) => { g.outputs[0].name = g.nodes[3].outputs[0]; g.nodes.pop(); },
};
for (const [k, f] of Object.entries(mistakes)) { const g = graph(); f(g); try { const bad = E.importGraph(g); I.verify(bad); out.importer[k] = { right: right(E.compile(bad)) }; } catch (e) { out.importer[k] = { message: e.message.split('\n').pop().trim() }; } }
{ const bad = E.importGraph(graph()); bad.values('add')[0].setArg(0, bad.values('relu')[0]); try { I.verify(bad); } catch (e) { out.importer['an operand taken from a later operation'] = { message: e.message.split('\n').pop().trim() }; } }
// the five wrong engines of §3.1 against every check of the chapter
const f0 = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/framework.json'))), ort = new Float32Array(new Uint8Array(Buffer.from(f0.ort_scores, 'base64')).buffer);
const again = (k) => { const g = graph(); mistakes[k](g); return E.importGraph(g); };
out.six = {};
for (const [k, w, b] of [['last add left out', again('the last add left out'), {}], ['relu before add', fn, BUGS['relu before add']], ['matmul reads row 0', fn, BUGS['matmul reads row 0']], ['matmul stops early', fn, BUGS['matmul stops early']], ['relu left out', again('the relu left out'), {}]]) {
  const run = E.compile(w, b); let reference = 0, onnxruntime = 0, ok = 0;
  for (let i = 0; i < D.count; i++) { const x = D.image(i), y = run(x).out; ok += argmax(y) === D.labels[i]; if (!(T.distance(y.data, I.interpret(w, [x]).get(I.resultOf(w)).data) <= 1)) reference++; if (!(T.distance(y.data, ort.subarray(10 * i, 10 * i + 10)) <= 1)) onnxruntime++; }
  out.six[k] = { right: ok, reference, onnxruntime, random: out.bugs[k] ? out.bugs[k].median : null };
}
// rounding: every element of every intermediate tensor, engine against reference
let worst = 0, rel = 0; const pts = [], r = T.rng(1), run = E.compile(fn), broken = E.compile(fn, BUGS['matmul stops early']), bad = [];
ref.forEach((_, i) => { const x = D.image(i), want = I.interpret(fn, [x]), vs = [...fn.params, ...fn.values()], { bufs } = run(x), b2 = broken(x).bufs; vs.slice(5, 10).forEach((v, k) => { const w = want.get(v).data; for (let j = 0; j < w.length; j++) { const d = Math.abs(bufs[5 + k].data[j] - w[j]), e = Math.abs(b2[5 + k].data[j] - w[j]); worst = Math.max(worst, d); if (d && r() < 0.03) pts.push([+Math.abs(w[j]).toPrecision(3), +d.toPrecision(3)]); if (e && k >= 3 && r() < 0.06) bad.push([+Math.abs(w[j]).toPrecision(3), +e.toPrecision(3)]); } }); });
out.rounding = { worst, points: pts, broken: bad, digitsDistance: Math.max(...ref.map((q, i) => T.distance(run(D.image(i)).out.data, q.data))) };
let far = 0; for (let s = 1; s <= 20000; s++) { const g = T.randomGraph(s); far = Math.max(far, T.distance(E.compile(g.fn)(g.x).out.data, I.interpret(g.fn, [g.x]).get(I.resultOf(g.fn)).data)); } out.rounding.randomDistance = far;
const t = B.now(); T.search({}, { tries: 1000 }); out.thousandMs = (B.now() - t) / 1e6;
{ const x = D.image(7); const e3 = E.load(E.build(readModel(D.onnx()))), m = B.rounds({ engine: () => e3(x.data), reference: () => I.interpret(fn, [x]) }, 9, { warmup: 2000, samples: 300, inner: 10 }); out.time = { engine: m.engine.median, reference: m.reference.median }; }
fs.writeFileSync(path.join(__dirname, '../data/ir.json'), JSON.stringify(out)); console.log(JSON.stringify({ ...out, rounding: { ...out.rounding, points: pts.length, broken: bad.length } }, null, 1));
