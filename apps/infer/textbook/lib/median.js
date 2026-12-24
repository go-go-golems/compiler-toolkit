// lib/median.js: the median of nine numbers with 19 exchanges, for four pixels at a time. For Chapter 18.
const E = require('book:lib/emit'), { memoryFor } = require('book:lib/engine6');
//#region exchanges
// after an exchange [i, j], i holds the smaller and j the larger of the
// two. After these 19, the middle one of the nine stands at place 4
const EXCHANGES = [[1, 2], [4, 5], [7, 8], [0, 1], [3, 4], [6, 7], [1, 2],
  [4, 5], [7, 8], [0, 3], [5, 8], [4, 7], [3, 6], [1, 4], [2, 5], [4, 7],
  [4, 2], [6, 4], [4, 2]];
//#endregion
const inOrder = (list, nine) => { const a = [...nine]; for (const [i, j] of list) if (a[i] > a[j]) [a[i], a[j]] = [a[j], a[i]]; return a; };
const place = (v) => ({ v, type: 'i32' });
//#region kernel
// a has a border of zeros, so its rows are two numbers longer
const kernel = (P, Q) => E.module('kernel', ['y', 'a'], (t, y, a) => {
  const { b, i, add, vec, loop } = t, row = 4 * (Q + 2);
  const load = (p, offset) => b['v128.load'](p, { offset, align: 2 });
  loop(i(0), i(P), 1, [y, a].map(place), (_, two) => {
    const [o, f] = loop(i(0), i(Q / 4), 1, two.map(place), (_, [p, q]) => {
      const nine = [0, 1, 2].flatMap((r) =>
        [0, 4, 8].map((c) => load(q, r * row + c)));
      for (const [m, n] of EXCHANGES)
        [nine[m], nine[n]] = [vec('min', nine[m], nine[n]),
          vec('max', nine[m], nine[n])];
      b['v128.store'](p, nine[4], { offset: 0, align: 2 });
      return [add(p, i(16)), add(q, i(16))];
    }, true);
    return [o, add(f, i(8))];
  }, true);
});
//#endregion
const made = new Map();
// the same signature as the function in lib/library.js, for pictures with one channel and rows of a multiple of 4 pixels
function median(out, a) { const [, , P, Q] = a.shape, key = `${P} ${Q}`; let m = made.get(key); if (!m) { const n = (P + 2) * (Q + 2), at = 64 + Math.ceil(4 * n / 64) * 64, memory = memoryFor(at + 4 * P * Q), f = E.instantiate(kernel(P, Q), memory); made.set(key, m = { wide: new Float32Array(memory.buffer, 64, n), y: new Float32Array(memory.buffer, at, P * Q), run: () => f(at, 64) }); } for (let p = 0; p < P; p++) for (let q = 0, o = (p + 1) * (Q + 2) + 1; q < Q; q++) m.wide[o + q] = a.data[p * Q + q]; m.run(); out.data.set(m.y); }
module.exports = { EXCHANGES, inOrder, kernel, median };
