// lib/testing6.js: a schedule must not change the result. Random kernels under random schedules, compared with the plain loops.
const N = require('book:lib/notation'), { nest, plain } = require('book:lib/loops'), P = require('book:lib/printers'), { run } = require('book:lib/looprun'), { size } = require('book:lib/tensor'), { randomTensor } = require('book:lib/netlang'), { rng } = require('book:lib/testing');
const pick = (r, a) => a[Math.floor(r() * a.length)], shuffle = (r, a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
function randomKernel(r) {
  const d = (m) => 1 + Math.floor(r() * m), kind = pick(r, ['matmul', 'matmul', 'conv', 'conv', 'add', 'relu', 'transpose']); let shapes, shape, attrs = {};
  if (kind === 'matmul') { const [m, k, n] = [d(9), d(9), d(21)]; shapes = [[m, k], [k, n]]; shape = [m, n]; } else if (kind === 'conv') { const s = pick(r, [1, 1, 2]), h = d(5), v = d(5), pad = Math.floor(r() * 3), R = d(9) + h, S = d(19) + v, c = d(3), o = d(5); shapes = [[1, c, R, S], [o, c, h, v]]; shape = [1, o, Math.floor((R + 2 * pad - h) / s) + 1, Math.floor((S + 2 * pad - v) / s) + 1]; attrs = { stride: s, pad }; } else if (kind === 'transpose') { const perm = shuffle(r, [0, 1, 2, 3]), a = [d(3), d(4), d(5), d(11)]; shapes = [a]; shape = perm.map((p) => a[p]); attrs = { perm }; } else { shape = [d(3), d(4), d(5), d(19)]; const b = shape.map((n) => (r() < 0.3 ? 1 : n)); shapes = kind === 'add' ? [shape, b] : [shape]; }
  return { kind, shapes, shape, attrs, text: N.describe(kind, shapes, shape, attrs) };
}
//#region randomSchedule
function randomSchedule(d, r) {
  const over = d.sum?.over ?? [], last = d.vars.at(-1);
  let words = shuffle(r, [...d.vars, ...over]);
  // tile some of the loops; the outer one goes to an earlier place
  for (const v of shuffle(r, words).slice(0, 3)) {
    const at = Math.floor(r() * (words.indexOf(v) + 1));
    words.splice(at, 0, `${v}${v}:${pick(r, [2, 3, 4, 8, 16])}`);
  }
  // unrolled loops and the vector loop go to the end
  const inner = r() < 0.7 ? [`${last}:vector`] : [];
  if (r() < 0.5 && d.vars.length > 1) inner.unshift(`${d.vars.at(-2)}:unroll`);
  const fixed = inner.map((w) => w.split(':')[0]);
  words = words.filter((w) => !fixed.includes(w));
  return [...words, ...inner].join(' ');
}
//#endregion
const bufs = (q) => { const o = { y: new Float32Array(size(q.shape)).fill(777) }; q.shapes.forEach((s, i) => { o['ab'[i]] = randomTensor(s, i + 1).data; }); return o; }, table = (q) => Object.fromEntries([['y', q.shape], ...q.shapes.map((s, i) => ['ab'[i], s])]);
const want = (q) => run(nest(q.text, table(q)), bufs(q)), distance = (a, b) => a.reduce((m, v, i) => Math.max(m, Number.isNaN(b[i]) ? Infinity : Math.abs(v - b[i])), 0);
// exec(nest, data) → result; by default the interpreter of trees
function hunt(tries, { exec = (k, data) => run(k, data), from = 1 } = {}) { let done = 0, exact = 0; for (let seed = from; seed < from + tries; seed++) { const r = rng(seed), q = randomKernel(r), s = randomSchedule(N.parse(q.text), r); let k; try { k = nest(q.text, table(q), s); } catch (e) { if (/fixed|outside; tile|too many/.test(e.message)) continue; return { seed, q, s, message: e.message }; } done++; const w = want(q), y = exec(k, bufs(q)), e = distance(w, y); if (e === 0) exact++; if (!(e < 1e-4)) return { seed, q, s, message: `differs by ${e}`, k }; } return { seed: null, done, exact }; }
module.exports = { randomKernel, randomSchedule, hunt, table, bufs, want, distance };
