// checks/02-engine.js: Chapter 2's transcript, byte positions, orders and results.
const { assert, says: S, text, near } = require('./_text.js'), says = S('02-engine');
const { execFileSync } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
const D = require('book:lib/digits'), { readModel, readTensor } = require('book:lib/onnx'), { varint, fields } = require('book:lib/protobuf'), E = require('book:lib/engine2'), { walk } = require('book:lib/onnx-fields'), M = require('book:lib/measured'), T = require('book:lib/tensor'), G = require('book:lib/eager');
const root = path.join(__dirname, '..'), src = D.onnx(), file = E.build(readModel(src));

// §2.1: the session is what the commands print
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'minirt-')), run = (...a) => execFileSync(process.execPath, [root + '/bin/minirt.js', ...a], { cwd: root, encoding: 'utf8' }).trim();
says(run('inspect', 'data/digits.onnx')); says(run('build', 'data/digits.onnx', '-o', tmp + '/digits.engine').replaceAll(tmp + '/', '')); says(run('run', tmp + '/digits.engine', '--image', '7'));

// §2.2: varints, tags, fields
const list = walk(src), graph = list.find((f) => f.name === 'graph'); assert.equal(list.length, 78); assert.equal(list[3], graph); assert.equal(graph.end - graph.body, 10013);
assert.deepEqual([...src.slice(20, 22)], [0x9d, 0x4e]); assert.deepEqual(varint(src, 20), [10013, 22]); assert.equal(29 + 78 * 128, 10013); assert.equal(list[35].name, 'dims'); assert.equal(list[35].value, 64); assert.equal(list[36].value, 32); assert.equal(list[34].name, 'initializer');
for (const n of [0, 1, 127, 128, 300, 10013, 2 ** 31, 2 ** 40]) { const b = []; let m = n; while (m > 127) { b.push(m % 128 + 128); m = Math.floor(m / 128); } b.push(m); assert.deepEqual(varint(Uint8Array.from(b), 0), [n, b.length]); }
{ const extra = Uint8Array.from([...src, 0xfa, 0x07, 3, 1, 2, 3]); assert.deepEqual(readModel(extra).graph.nodes, readModel(src).graph.nodes); }   // field 127, unknown: skipped
assert.throws(() => readTensor(Uint8Array.from([8, 2, 16, 7])), /only f32/);
// a number without a last byte, one longer than 64 bits, and a file cut off anywhere but between two outermost fields are errors
assert.throws(() => varint(Uint8Array.of(128), 0), /no last byte/); assert.throws(() => varint(new Uint8Array(20).fill(128), 0), /no last byte/); assert.equal(varint(Uint8Array.of(...Array(9).fill(255), 1), 0)[1], 10);
assert.throws(() => [...fields(Uint8Array.of(0x0a, 5, 1, 2))], /cut off/); { const ends = new Set([...fields(src)].map((f) => f.end)); for (let n = 1; n < src.length; n++) if (!ends.has(n)) assert.throws(() => readModel(src.slice(0, n)), /no last byte|cut off/, `cut at ${n}`); }

// §2.4: the opposite order stops makePlan, any stored order gives a valid order, a cycle gives an error
const g = readModel(src).graph; assert.throws(() => E.makePlan({ ...g, nodes: [...g.nodes].reverse() }), (e) => { says(`${e.name}: ${e.message}`); return true; });
{ const { BRANCHES } = require('book:lib/graphs'), order = (left, have) => left.length ? left.reduce((n, x, i) => n + (x.inputs.every((t) => have.has(t)) ? order(left.filter((_, j) => j !== i), new Set([...have, ...x.outputs])) : 0), 0) : 1; const B = BRANCHES; assert.equal(order(B.nodes, new Set(B.known ?? B.inputs ?? ['x'])), 6); says('You should find 6'); }
const known = ['image', ...Object.keys(g.weights)];
assert.deepEqual(E.topological([...g.nodes].reverse(), known), g.nodes);
const n = (op, inputs, out) => ({ op, inputs, outputs: [out] }); assert.throws(() => E.topological([n('Add', ['a', 'd'], 'b'), n('Relu', ['b'], 'd')], ['a']), /no node can run/);

// §2.2, §2.3 and §2.5: the plan, the first answer and the file
const p = E.makePlan(g); says("{ kernel: 'matmul', args: [0, 1], out: 5 }"); assert.deepEqual(p.steps[0], { kernel: 'matmul', args: [0, 1], out: 5 }); { const y = E.prepare(p)(D.image(7).data); says([...y].slice(0, 6).map((v) => v.toFixed(2)).join(', ')); assert.equal([...y].indexOf(Math.max(...y)), 4); }
p.buffers.forEach((b, i) => says(`${i}  ${b.name}`)); p.steps.forEach((s) => says(`${s.kernel.padEnd(7)} reads ${s.args.join(', ')}`));
 assert.equal(p.buffers.length, 10); assert.equal(p.steps.length, 5); assert.throws(() => E.makePlan({ ...g, nodes: [n('Softmax', ['image'], 'scores')] }), /no kernel for operator Softmax/);
for (const b of [5, 6, 7, 8]) { const w = p.steps.findIndex((s) => s.out === b), r = p.steps.flatMap((s, i) => (s.args.includes(b) ? [i] : [])); assert.deepEqual(r, [w + 1]); }
const len = new DataView(file.buffer).getUint32(8, true), head = JSON.parse(new TextDecoder().decode(file.subarray(12, 12 + len))); assert.equal(len, 444); says('444 bytes long');
const start = Math.ceil((12 + len) / 64) * 64; assert.equal(start, 512); for (const b of head.buffers) if (b.at !== undefined) assert.equal((start + b.at) % 64, 0);
const raw = list.find((f) => f.name === 'raw_data'); assert.equal(raw.body, 302); says('begin there at byte 302');
assert.throws(() => new Float32Array(src.slice().buffer, 302, 2048), (e) => { says(`${e.name}: ${e.message}`); return true; });

// §2.8: the answers and the recorded comparison
const go = E.load(file), eager = G.model(D.weights); for (let i = 0; i < D.count; i++) assert.deepEqual([...go(D.image(i).data)], [...eager(D.image(i)).data]);
const e = M.engine; assert.equal(e.same, 360); assert.equal(e.diffs.equal, 1105); says(e.worst.toFixed(7)); assert(e.worst < 1e-5);
const us = (x) => (x / 1000).toFixed(1); says(`| ${us(e.run.eager)} µs |`, `| ${us(e.run.engine2)} µs |`, `| ${us(e.run.byhand)} µs |`); assert.equal(us(e.run.eager - e.run.byhand), '1.9'); assert.equal(us(e.run.eager - e.run.engine2), '1.5'); says('Of the 1.9 µs', 'the engine removes 1.5');
near(M.peak / 0.48, 60, 0.06, 'below what WebAssembly can do'); assert.equal(Math.ceil((512 + 2048 * 4 + 128 + 1280 + 40) / 64) * 64 , 10176); says('Compute where it ends');
console.log('checks/02-engine.js: ok');
