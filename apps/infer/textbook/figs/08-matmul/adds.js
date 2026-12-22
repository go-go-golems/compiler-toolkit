// Figure 8.1: additions that wait for each other, and eight sums side by side.
const S = require('../_svg.js');
module.exports = () => {
  const c = 26, X = (t) => 120 + t * c, n = 12; let s = ''; const axis = (y) => { for (let t = 0; t <= n; t++) s += S.line(X(t), y - 4, X(t), y, 'mut', 0.8); s += S.text(X(n) + 8, y, 'cycles', 'mut'); };
  s += S.text(14, 20, 'one sum', 'b'); axis(34); for (let k = 0; k < 3; k++) s += S.rect(X(4 * k) + 1, 40, 4 * c - 2, 18, 'f-sel') + S.text(X(4 * k + 2), 53, `+ term ${k}`, '', 'middle', 'font-size="10.5"') + (k ? S.path(`M${X(4 * k) - 5},49 h5`, 'acc', 1.4) : ''); s += S.text(14, 53, 's0', 'mut') + S.text(X(n) + 8, 53, '3 additions finished', 'b');
  s += S.text(14, 88, 'eight sums', 'b'); axis(102); for (let q = 0; q < 8; q++) { const y = 108 + q * 17, at = Math.floor(q / 2); s += S.text(14, y + 11, `s${q}`, 'mut'); for (let t = at; t < n; t += 4) { const w = Math.min(4, n - t); s += S.rect(X(t) + 1, y, w * c - 2, 14, w < 4 ? 'f-fill' : 'f-fill2') + (w > 1 ? S.text(X(t) + w * c / 2, y + 10.5, `+ term ${(t - at) / 4}`, '', 'middle', 'font-size="9.5"') : ''); } }
  const done = Array.from({ length: 8 }, (_, q) => Math.floor((n - Math.floor(q / 2)) / 4)).reduce((a, b) => a + b, 0); s += S.text(X(n) + 8, 119, `${done} finished,`, 'b') + S.text(X(n) + 8, 134, 'two started in', 'mut') + S.text(X(n) + 8, 149, 'every cycle', 'mut'); return S.svg(560, 250, s);
};
