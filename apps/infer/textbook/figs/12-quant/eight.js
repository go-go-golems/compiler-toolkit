// Walkthrough 12.1: eight numbers, a scale, rounding, clipping and the way back.
const S = require('../_svg.js'), Q = require('book:lib/quant');
module.exports = () => {
  const x = [0.3, -1.25, 0.017, 2.7, 0, 0.955, -0.004, 1.111], s0 = 0.02, X = (i) => 152 + i * 62, rows = ['the number', `divided by ${s0}`, 'rounded', 'clipped', `times ${s0}`, 'error'], f = (v, d) => { const t = String(+v.toFixed(d)); return t.replace('-', '−'); };
  const vals = [x.map((v) => f(v, 3)), x.map((v) => f(v / s0, 2)), x.map((v) => f(Q.quantize(v, s0, 24), 0)), x.map((v) => f(Q.quantize(v, s0), 0)), x.map((v) => f(Q.quantize(v, s0) * s0, 2)), x.map((v) => f(Q.quantize(v, s0) * s0 - v, 3))];
  const notes = ['Eight real numbers. They shall fit into eight bits each. The scale is 0.02.', 'Dividing by the scale says how many steps each number is.', 'Whole numbers only. 55.55 becomes 56, and 0.85 becomes 1. −0.2 becomes 0: small numbers vanish.', 'The largest number with eight bits is 127. 135 does not fit and becomes 127.', 'Whoever reads the numbers multiplies them by the scale.', 'Rounding is wrong by at most 0.01, half of the scale. The clipped number is wrong by 0.16.'];
  const frames = notes.map((note, k) => { let s = ''; for (let r = 0; r <= k; r++) { const y = 16 + r * 38; s += S.text(14, y + 18, rows[r], r === k ? 'b' : 'mut'); vals[r].forEach((t, i) => { const hot = i === 3 && r >= 3; s += S.rect(X(i), y, 56, 28, r === 3 || r === 2 ? 'f-fill2' : r === 5 ? 'f-paper' : 'f-paper', r === 5 ? 'stroke="none"' : '') + S.text(X(i) + 28, y + 18.5, t, hot ? 'acc b' : r === k ? 'b' : '', 'middle'); if (r) s += S.line(X(i) + 28, y - 10, X(i) + 28, y, 'hair', 1); }); } return { svg: S.svg(660, 246, s), caption: note }; });
  return { title: 'Eight numbers in eight bits', frames };
};
