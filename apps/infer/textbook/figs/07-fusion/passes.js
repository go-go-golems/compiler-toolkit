// Figure 7.1: four walks over memory, and one.
const S = require('../_svg.js');
module.exports = () => {
  let s = S.text(14, 18, 'four kernels', 'b') + S.text(430, 18, 'one kernel', 'b'); const arr = (x, y, n, cls) => S.rect(x, y, 20, 150, cls) + S.text(x + 10, y + 166, n, 'b', 'middle'), names = ['x', 't', 'u', 'v', 'y'], X = (i) => 30 + i * 84;
  names.forEach((n, i) => { s += arr(X(i), 34, n, i === 0 || i === 4 ? 'f-fill2' : 'f-acc'); }); ['x · c', 't + d', 'max(u, 0)', 'x · v'].forEach((t, i) => { const a = X(i) + 22, b = X(i + 1) - 3; for (const y of [58, 98, 138]) s += S.arrow(a, y, b, y, 'ink', 0.9); s += S.text((a + b) / 2, 48, t, '', 'middle', 'font-size="10"') + S.text((a + b) / 2, 178, `walk ${i + 1}`, 'mut', 'middle', 'font-size="9.5"'); });
  s += arr(446, 34, 'x', 'f-fill2') + arr(630, 34, 'y', 'f-fill2'); for (const y of [58, 98, 138]) s += S.arrow(468, y, 627, y, 'ink', 0.9); s += S.rect(484, 68, 128, 22, 'f-paper') + S.text(548, 83, 'x · max(x · c + d, 0)', '', 'middle', 'font-size="10.5"') + S.text(548, 178, 'one walk', 'mut', 'middle', 'font-size="9.5"'); s += S.text(14, 220, 'red: tensors that are written only to be read by the next kernel', 'acc'); return S.svg(680, 230, s);
};
