// measure/engine.js: Chapter 2's numbers: building, loading and running the first engine → data/engine.json
require('./setup.js');
const fs = require('fs'), path = require('path');
const { readModel } = require('book:lib/onnx'), G = require('book:lib/engine2'), D = require('book:lib/digits'), B = require('book:lib/bench'), E = require('book:lib/eager'), H = require('book:lib/byhand');
const src = D.onnx(), file = G.build(readModel(src)), run = G.load(file), y = new Float32Array(10), xs = Array.from({ length: D.count }, (_, i) => D.image(i)), at = (i) => xs[i % xs.length];
const once = (f) => { const t = B.now(); f(); return B.now() - t; };
const e = E.model(D.weights), h = H.specialize(D.weights);
const t = B.rounds({ eager: (i) => e(at(i)), engine2: (i) => run(at(i).data), byhand: (i) => h(at(i).data, y) }, 60, { warmup: 1000, samples: 200, inner: 40 });
const p = B.rounds({ parse: () => readModel(src), build: () => G.build(readModel(src)), load: () => G.load(file) }, 60, { warmup: 300, samples: 300, inner: 1 });
const f = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/framework.json'))), ort = new Float32Array(new Uint8Array(Buffer.from(f.ort_scores, 'base64')).buffer);
let worst = 0, same = 0; const diffs = {}; for (let i = 0; i < D.count; i++) { const s = run(at(i).data); let a = 0, b = 0; for (let j = 0; j < 10; j++) { const d = Math.abs(s[j] - ort[10 * i + j]); worst = Math.max(worst, d); const k = d === 0 ? 'equal' : Math.floor(Math.log10(d)); diffs[k] = (diffs[k] || 0) + 1; if (s[j] > s[a]) a = j; if (ort[10 * i + j] > ort[10 * i + b]) b = j; } same += a === b; }
const out = { onnxBytes: src.length, engineBytes: file.length, run: Object.fromEntries(Object.entries(t).map(([k, m]) => [k, m.median])), phases: Object.fromEntries(Object.entries(p).map(([k, m]) => [k, m.median])), worst, same, diffs };
fs.writeFileSync(path.join(__dirname, '../data/engine.json'), JSON.stringify(out)); console.log(out);
