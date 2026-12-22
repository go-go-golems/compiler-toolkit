// lib/testing4.js: random networks for the IR of Chapter 4, and the comparison of a network before and after a change.
const { Net, shapeOf, interpret, resultOf, verify, inferTypes } = require('book:lib/ir4'), { tensor, size } = require('book:lib/tensor'), { rng } = require('book:lib/testing');
// shapes are [N, C, R, S] or [M, N]; steps are chosen so that every rule of lib/rewrite.js has something to match
function randomNet(seed, { steps = 2 + (seed % 6) } = {}) {
  const r = rng(seed * 101 + 3), int = (n) => Math.floor(r() * n), pick = (a) => a[int(a.length)], dim = (m = 4) => 1 + int(m);
  const random = (shape, lo = -1.5, hi = 1.5) => tensor(shape, Float32Array.from({ length: size(shape) }, () => lo + (hi - lo) * r())), perms = [[0, 2, 3, 1], [0, 3, 1, 2], [0, 2, 1, 3], [0, 1, 3, 2], [0, 3, 2, 1]];
  const input = r() < 0.75 ? [dim(2), dim(3), 2 + int(4), 2 + int(4)] : [dim(), dim()];
  const fn = Net.module().fn('random', ['x'], (b, x) => {
    const pool = [[x, input]], w = (s, lo, hi) => b.weight({ value: random(s, lo, hi) }), last = () => pool[pool.length - 1];
    const push = (v, s) => pool.push([v, s]);
    for (let n = 0; n < steps; n++) {
      const [v, s] = r() < 0.85 ? last() : pick(pool), four = s.length === 4;
      const kinds = ['relu', 'const', 'const', 'const', ...(four ? ['transpose', 'transpose', 'transpose', 'conv', 'conv', 'norm', 'matmul'] : ['matmul', 'matmul', 'transpose2']), 'skip', ...(n === steps - 1 && four ? ['mean'] : [])], k = pick(kinds);
      if (k === 'relu') push(b.relu(v), s);
      else if (k === 'const') { const op = pick(['add', 'sub', 'mul', 'div']), c = pick([[], s.slice(-1), four ? [s[1], 1, 1] : [1, s[1]], s.map(() => 1)]); push(b[op](v, op === 'div' ? w(c, 0.5, 2) : w(c)), s); }
      else if (k === 'transpose') { const perm = pick(perms); push(b.transpose(v, { perm }), perm.map((d) => s[d])); }
      else if (k === 'transpose2') push(b.transpose(v, { perm: [1, 0] }), [s[1], s[0]]);
      else if (k === 'conv') { const D = dim(3), H = Math.min(s[2], dim(3)), V = Math.min(s[3], dim(3)), pad = int(2), stride = 1 + int(2); const c = b.conv(v, w([D, s[1], H, V], -0.8, 0.8), { stride, pad }); push(c, [s[0], D, Math.floor((s[2] + 2 * pad - H) / stride) + 1, Math.floor((s[3] + 2 * pad - V) / stride) + 1]); }
      else if (k === 'norm') push(b.norm(v, w([s[1]]), w([s[1]]), w([s[1]]), w([s[1]], 0.3, 2), { eps: 1e-5 }), s);
      else if (k === 'matmul') { const N = dim(); push(b.matmul(v, w([s[s.length - 1], N])), [...s.slice(0, -1), N]); }
      else if (k === 'mean') { const axes = pick([[2, 3], [1, 2], [3], [2]]); push(b.mean(v, { axes }), s.filter((_, d) => !axes.includes(d))); }
      else { const same = pool.filter(([, t]) => `${t}` === `${s}`); push(b.add(v, pick(same)[0]), s); }
    }
    b.ret(last()[0]);
  });
  fn.meta = { inputs: [input], output: null }; fn.meta.output = shapeOf(resultOf(fn)); return { fn, x: random(input, -2, 2) };
}
//#region preserved
// does fn still mean what it meant? Rounding is judged by the largest
// number on the way, for the reason given in §3.5
function preserved(fn, x, change) {
  const run = () => {
    const all = interpret(fn, [x]);
    return { y: all.get(resultOf(fn)).data, all };
  };
  const before = run();
  let top = 0;
  for (const t of before.all.values())
    for (const v of t.data) top = Math.max(top, Math.abs(v));
  change(fn);
  verify(fn);
  const after = run().y;
  return before.y.every((v, i) =>
    Math.abs(v - after[i]) <= 1e-5 * (1 + top));
}
//#endregion
// the first random network whose meaning a pass changes; also counts the networks that the pass changed at all
function hunt(pass, { from = 1, tries = 500 } = {}) {
  let fired = 0; for (let seed = from; seed < from + tries; seed++) { const { fn, x } = randomNet(seed), r = fn.revision; let ok, message = null; try { ok = preserved(fn, x, (f) => f.apply(pass)); } catch (e) { ok = false; message = e.message; } if (fn.revision !== r) fired++; if (!ok) return { seed, message, fired }; } return { seed: null, fired };
}
module.exports = { randomNet, preserved, hunt };
