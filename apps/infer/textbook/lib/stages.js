// lib/stages.js: the second network as the compiler of each chapter builds it. For the table at the end of every chapter from 4 on
// and the command minirt time.
const P = require('book:lib/pictures'), { readModel } = require('book:lib/onnx4'), E4 = require('book:lib/engine4'), R = require('book:lib/rewrite'), E6 = require('book:lib/engine6'), E7 = require('book:lib/engine7'), F = require('book:lib/fuse'), C = require('book:lib/conv'), { template } = require('book:lib/matmul'), T = require('book:lib/tuner'), H = require('book:lib/choose'), Q = require('book:lib/quant'), QT = require('book:lib/quanttest'), X = require('book:lib/qdq'), X8 = require('book:lib/int8'), PR = require('book:lib/program'), ME = require('book:lib/memory'), FI = require('book:lib/file'), RT = require('book:lib/runtime');
const fresh = () => E4.importGraph(readModel(P.onnx()).graph), clean = () => { const f = fresh(); f.apply(R.optimize); return f; };
// what Chapters 8 and 9 end with: packed products, and Winograd's method wherever it applies
const byRule = (k) => (k.heavy?.is('conv') ? C.winograd(4)(k) ?? C.channelsLast()(k) : null) ?? (k.heavy?.is('matmul') && k.shapes.y.length > 2 ? template({ R: 2, C: 16, packed: true })(k) : null) ?? E7.byHand(k), packed = (k) => (k.heavy?.is('conv') ? E7.byHand(k) : byRule(k));
const whole = (fn, kernels, o) => { const p = H.problemOf(kernels, o), s = H.solve(p); return H.build(p, s.chosen, { param: fn.params[0], result: kernels.result, types: kernels.types }); };
const rounded = (fold) => { const n = clean(); return Q.quantized(n, { bits: 8, seen: QT.seenFor(n), fold }); };
/** each: chapter, name, make({ tune }) → { run, kernels, between in bytes } ; tune: (kernel, options) → { winner }, as in lib/tuner.js */
const STAGES = [
  { chapter: 4, name: 'as exported', make: () => plain(fresh()) },
  { chapter: 4, name: 'cleaned by rules', make: () => plain(clean()) },
  { chapter: 6, name: 'generated kernels', make: () => { const r = E6.build(clean()); return { run: r, kernels: r.kernels.length, between: E7.build(clean(), { policy: 'none' }).between }; } },
  { chapter: 7, name: 'fused', make: () => of(E7.build(clean())) },
  { chapter: 8, name: 'products packed', make: () => of(E7.build(clean(), { choose: packed })) },
  { chapter: 9, name: 'convolutions by a rule', make: () => of(E7.build(clean(), { choose: byRule })) },
  { chapter: 10, name: 'every kernel tuned', make: ({ tune }) => of(E7.build(clean(), { choose: (k) => tune(k, {}).winner.choice })) },
  { chapter: 11, name: 'layouts chosen together', make: ({ tune }) => { const f = clean(), r = of(whole(f, F.fuse(F.kernelsOf(f)), { tune })); return { ...r, memory: ME.planOf(tuned(tune), { method: ME.apart, share: false }).arena }; } },
  { chapter: 12, name: 'rounded to 8 bits', make: ({ tune }) => { const f = rounded(true); return of(whole(f, F.fuse(F.kernelsOf(f)), { tune })); } },
  { chapter: 13, name: 'kernels on 8-bit numbers', make: ({ tune }) => { const f = X.lower(rounded(false)); return of(whole(f, X.integerKernels(f), { tune, extra: [X8.DOT] })); } },
  { chapter: 14, name: 'memory planned', make: ({ tune }) => { const p = tuned(tune), plan = ME.planOf(p); return { run: PR.runner(p, plan.at), kernels: 11, between: null, memory: plan.arena }; } },
  { chapter: 15, name: 'loaded from a file', make: ({ tune }) => { const p = tuned(tune), plan = ME.planOf(p), c = RT.context(RT.open(FI.write(p, plan))); return { run: (x) => c.run(x), kernels: 11, between: null, memory: plan.arena }; } },
];
const tuned = (tune) => { const f = clean(), k = F.fuse(F.kernelsOf(f)), p = H.problemOf(k, { tune }), s = H.solve(p); return PR.programOf(p, s.chosen, { param: f.params[0], result: k.result, types: k.types }); };
const plain = (f) => { const plan = E4.planOf(f), r = E4.prepare(plan); return { run: r, kernels: plan.steps.length, between: null }; }, of = (r) => ({ run: r, kernels: r.steps.length, between: r.between });
// right answers among the 360 test pictures
const right = (run) => { let n = 0; for (let i = 0; i < P.count; i++) { const y = run(P.picture(i, 0, 0).data); let m = 0; for (let j = 1; j < 10; j++) if (y[j] > y[m]) m = j; if (m === P.labels[i]) n++; } return n; };
// the rows as text, up to a chapter
const time = (us) => (us >= 9950 ? `${(us / 1000).toFixed(1)} ms` : us >= 1000 ? `${(us / 1000).toFixed(2)} ms` : `${us.toFixed(0)} µs`);
const table = (rows, chapter = 99) => (chapter < 14 || chapter === 99 ? ['chapter                       kernels   one request   right', ...rows.filter((r) => r.chapter <= chapter && r.chapter < 14).map((r) => `${String(r.chapter).padStart(4)}   ${r.name.padEnd(25)}${String(r.kernels).padStart(4)}${time(r.us).padStart(14)}${String(r.right).padStart(8)}`)] : ['chapter                       kernels   one request   right    memory', ...rows.filter((r) => r.chapter <= chapter && r.memory).map((r) => `${String(r.chapter).padStart(4)}   ${r.name.padEnd(25)}${String(r.kernels).padStart(4)}${time(r.us).padStart(14)}${String(r.right).padStart(8)}${`${Math.round(r.memory / 1024)} KB`.padStart(10)}`)]).join('\n');
module.exports = { STAGES, right, table, fresh, clean, byRule };
