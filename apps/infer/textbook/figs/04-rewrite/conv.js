// Figure 4.1: one element of a convolution, and one at the border where the padding is.
const S = require('../_svg.js');
module.exports = () => {
  const x = [[1, 2, 3], [4, 5, 6], [7, 8, 9]], w = [[1, 0], [0, -1]], c = 30; let s = '';
  const at = (i, j) => (i < 0 || j < 0 || i > 2 || j > 2 ? 0 : x[i][j]);
  const panel = (X, pi, pj, note) => {
    for (let i = -1; i < 4; i++) for (let j = -1; j < 4; j++) { const inside = i >= 0 && j >= 0 && i < 3 && j < 3; s += S.rect(X + (j + 1) * c, 44 + (i + 1) * c, c, c, inside ? 'f-paper' : 'f-fill') + S.text(X + (j + 1.5) * c, 44 + (i + 1.5) * c + 4, at(i, j), inside ? '' : 'mut', 'middle'); }
    s += S.rect(X + (pj + 1) * c, 44 + (pi + 1) * c, 2 * c, 2 * c, 'f-sel') + `<rect x="${X + (pj + 1) * c}" y="${44 + (pi + 1) * c}" width="${2 * c}" height="${2 * c}" fill="none" class="acc" stroke-width="2"/>`;
    let sum = 0; const t = []; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { sum += w[i][j] * at(pi + i, pj + j); t.push(`${at(pi + i, pj + j)}·${w[i][j] < 0 ? `(${w[i][j]})` : w[i][j]}`); s += S.text(X + (pj + 1 + j) * c + c - 3, 44 + (pi + 1 + i) * c + 10, `×${w[i][j]}`, 'acc', 'end', 'font-size="8"'); }
    s += S.text(X, 32, note, 'lbl mut') + S.text(X, 216, `${t.join(' + ')} = ${sum}`, 'b');
  };
  panel(14, 0, 1, 'inside: y[1, 2]'); panel(190, -1, -1, 'at the corner: y[0, 0]');
  s += S.text(372, 32, 'the filter', 'lbl mut'); w.forEach((r, i) => r.forEach((v, j) => { s += S.rect(372 + j * c, 44 + i * c, c, c, 'f-sel') + S.text(372 + (j + 0.5) * c, 63 + i * c, v, 'b', 'middle'); }));
  s += S.text(466, 32, 'the result, 4 × 4', 'lbl mut'); for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) { let v = 0; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) v += w[i][j] * at(p - 1 + i, q - 1 + j); const hot = (p === 0 && q === 0) || (p === 1 && q === 2); s += S.rect(466 + q * c, 44 + p * c, c, c, hot ? 'f-sel' : 'f-paper') + S.text(466 + (q + 0.5) * c, 63 + p * c, v, hot ? 'b acc' : '', 'middle'); }
  s += S.text(372, 132, 'grey: zeros that', 'mut') + S.text(372, 147, 'the padding adds', 'mut'); return S.svg(680, 226, s);
};
