// Figure 8.2: where lines may go in a small cache with four sets of two places.
const S = require('../_svg.js');
module.exports = () => {
  let s = ''; const w = 66, cache = (X, title, order, note) => { s += S.text(X, 20, title, 'b'); const sets = [[], [], [], []], out = []; order.forEach(([l, name]) => { const q = sets[l % 4]; if (q.length === 2) out.push(q.shift()); q.push(name); }); for (let k = 0; k < 4; k++) { s += S.text(X, 62 + k * 28, `set ${k}`, 'mut'); for (let p = 0; p < 2; p++) { const v = sets[k][p]; s += S.rect(X + 38 + p * w, 45 + k * 28, w - 3, 24, v ? 'f-sel' : 'f-paper') + (v ? S.text(X + 38 + p * w + (w - 3) / 2, 61 + k * 28, v, 'b', 'middle') : ''); } } s += S.text(X, 38, order.map(([l]) => `line ${l}`).join(', '), 'mut') + S.text(X, 174, out.length ? `${out.join(', ')} had to leave` : note, out.length ? 'acc b' : ''); };
  cache(14, 'three rows of b, one line of each', [[0, 'row 0'], [4, 'row 1'], [8, 'row 2']], ''); cache(256, 'the same three rows, copied together', [[0, 'row 0'], [1, 'row 1'], [2, 'row 2']], 'all three fit');
  s += S.text(490, 62, 'Line n may only go', '') + S.text(490, 78, 'to set n mod 4.', '') + S.text(490, 104, 'Here a row of b has', 'mut') + S.text(490, 119, '4 lines, so its rows', 'mut') + S.text(490, 134, 'begin at 0, 4, 8, …', 'mut'); return S.svg(640, 186, s);
};
