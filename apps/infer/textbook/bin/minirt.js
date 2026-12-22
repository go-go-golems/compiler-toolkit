#!/usr/bin/env node
// bin/minirt.js: the two commands of the book, and one to look inside a file.
//   node bin/minirt.js inspect digits.onnx
//   node bin/minirt.js print digits.onnx            the network in the compiler's own form (Chapter 3)
//   node bin/minirt.js build digits.onnx -o digits.engine
//   node bin/minirt.js run digits.engine --image 7
//   node bin/minirt.js build data/pictures.onnx -o pictures.engine [--strip]     the compiler of Chapter 15; takes some seconds
//   node bin/minirt.js run pictures.engine --picture 7 [--weights other.onnx]
//   node bin/minirt.js debug data/pictures.onnx --picture 3 [--plant kernel|rule|memory]     every kernel against the interpreter (Chapter 20)
//   node bin/minirt.js time data/pictures.onnx --chapter 7      the second network, with the compiler of every chapter so far
require('../measure/setup.js');
const fs = require('fs'), { readModel } = require('book:lib/onnx'), E = require('book:lib/engine3'), I = require('book:lib/ir'), D = require('book:lib/digits');
const [cmd, file, ...rest] = process.argv.slice(2), opt = (k) => rest[rest.indexOf(k) + 1];
const bytes = (f) => new Uint8Array(fs.readFileSync(f)).slice();
const shape = (s) => `[${s.join(', ')}]`;
if (cmd === 'inspect') {
  const m = readModel(bytes(file)), g = m.graph;
  console.log(`made by ${m.producer}, format version ${m.ir}, operator set ${m.opset['ai.onnx']}`);
  for (const v of g.inputs) console.log(`input   ${v.name.padEnd(8)} f32${shape(v.shape)}`);
  for (const [k, t] of Object.entries(g.weights)) console.log(`weight  ${k.padEnd(8)} f32${shape(t.shape)}`);
  for (const n of g.nodes) console.log(`node    ${n.op.padEnd(8)} ${n.inputs.join(', ')} -> ${n.outputs.join(', ')}`);
  for (const v of g.outputs) console.log(`output  ${v.name.padEnd(8)} f32${shape(v.shape)}`);
} else if (cmd === 'build' && require('book:lib/onnx4').readModel(bytes(file)).graph.nodes.some((n) => n.op === 'Conv')) {
  const t = performance.now(), src = bytes(file), out = require('book:lib/compile').compile(src, { strip: rest.includes('--strip') });
  fs.writeFileSync(opt('-o'), out); console.log(`${file}: ${src.length} bytes\n${opt('-o')}: ${out.length} bytes, built in ${((performance.now() - t) / 1000).toFixed(1)} s`);
} else if (cmd === 'run' && Buffer.from(bytes(file).subarray(0, 8)).toString() === 'minirt15') {
  // only lib/runtime.js is needed for this, unless the weights come from an ONNX file
  const R = require('book:lib/runtime'), P = require('book:lib/pictures'), i = +opt('--picture') || 0, t = performance.now(); let other = null; if (rest.includes('--weights')) other = require('book:lib/file').weightsOf(bytes(opt('--weights')), require('book:lib/compile').rewritten);
  const c = R.context(R.open(bytes(file), { weights: other })), t1 = performance.now(), y = c.run(P.picture(i, 0, 0).data);
  console.log(`picture ${i}, labelled ${P.labels[i]}\nscores ${[...y].map((v) => v.toFixed(2)).join('  ')}\nanswer ${[...y].indexOf(Math.max(...y))}`); console.log(`loaded in ${(t1 - t).toFixed(1)} ms`);
} else if (cmd === 'build') {
  const src = bytes(file), out = E.build(readModel(src)), plan = E.planOf(E.importGraph(readModel(src).graph));
  fs.writeFileSync(opt('-o'), out);
  console.log(`${file}: ${src.length} bytes, ${plan.steps.length} nodes`);
  console.log(`${opt('-o')}: ${out.length} bytes, ${plan.steps.length} steps, ${plan.buffers.length} buffers`);
} else if (cmd === 'debug') {
  // kernel by kernel against the interpreter (Chapter 20); --plant kernel, rule or memory puts a mistake into the compiler first
  const S = require('book:lib/stages'), E7 = require('book:lib/engine7'), G = require('book:lib/debug'), FA = require('book:lib/faulty'), R = require('book:lib/rewrite'), P = require('book:lib/pictures'), { NAMES } = require('book:lib/final'), plant = rest.includes('--plant') ? opt('--plant') : '', x = P.picture(+opt('--picture') || 0);
  const table = (own) => { const g = S.fresh(); R.trace(g, Infinity, plant === 'rule' ? FA.sets : undefined); let e = E7.build(g, { choose: plant === 'kernel' ? FA.chooseBad : S.byRule }); if (plant === 'memory') e = FA.early(e, 4, 5); return G.layers(e, g, x, { own }); }, a = table(true), b = table(false), f = (v) => (v ? v.toExponential(1) : '0').padStart(14);
  console.log('kernel                 own inputs  right inputs'); a.forEach((l, i) => console.log(NAMES[i].padEnd(19) + f(l.far) + f(b[i].far) + (b[i].far > 1e-3 ? '   wrong' : l.far > 1e-3 ? '   spoiled' : '')));
} else if (cmd === 'print') console.log(I.print(E.importGraph(readModel(bytes(file)).graph)));
else if (cmd === 'test') {
  const n = +opt('--graphs') || 1000, found = require('book:lib/testing').search({}, { tries: n });
  console.log(found ? `graph ${found.seed} disagrees with the reference:\n${I.print(found.fn)}` : `${n} random networks agree with the reference`);
} else if (cmd === 'run') {
  const i = +opt('--image'), y = E.load(bytes(file))(D.image(i).data);
  console.log(`image ${i}, labelled ${D.labels[i]}`);
  console.log('scores ' + [...y].map((v) => v.toFixed(2)).join('  '));
  console.log(`answer ${[...y].indexOf(Math.max(...y))}`);
} else if (cmd === 'time') {
  // the second network with the compiler of every chapter; the tuner needs about ten seconds for each of the last rows
  const { STAGES, right, table } = require('book:lib/stages'), T = require('book:lib/tuner'), { best } = require('../measure/quick.js'), P = require('book:lib/pictures'), x = P.picture(3, 0, 0).data, until = +opt('--chapter') || 99;
  if (Buffer.compare(Buffer.from(bytes(file)), Buffer.from(P.onnx()))) { console.error('minirt time knows only the network of the book, pictures.onnx'); process.exit(2); }
  console.log(table(STAGES.filter((s) => (until < 14 ? s.chapter <= until : s.chapter === 11 || (s.chapter >= 14 && s.chapter <= until))).map((s) => { const e = s.make({ tune: T.tune }); return { chapter: s.chapter, name: s.name, kernels: e.kernels, memory: e.memory, right: right(e.run), us: best(() => e.run(x), 100) * 1000 }; }), until));
} else { console.error('inspect | print | build | run | test | time'); process.exit(2); }
