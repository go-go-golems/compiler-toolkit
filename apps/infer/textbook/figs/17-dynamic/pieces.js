// Figure 17.3: the results of a kernel with two open indices for T = 10, by the piece of code that computes them.
const S = require('../_svg.js');
module.exports = () => {
  const T = 10, R = 4, C = 8, u = 17, X0 = 60, Y0 = 34; let s = S.text(X0, 14, 'j, 8 at a time', '') + S.text(X0 - 10, Y0 + 12, 'i', '', 'end'); const a = T - T % R, b = T - T % C; for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) { const p = (i < a ? 0 : 2) + (j < b ? 0 : 1); s += S.rect(X0 + j * u, Y0 + i * u, u - 1, u - 1, ['f-ink', 'f-sel', 'f-fill2', 'f-paper'][p]); } for (let i = 0; i < a; i += R) for (let j = 0; j < b; j += C) s += `<rect x="${X0 + j * u - 0.5}" y="${Y0 + i * u - 0.5}" width="${C * u}" height="${R * u}" fill="none" class="acc" stroke-width="2"/>`;
  const L = [['f-ink', 'whole tiles of 4 × 8 results'], ['f-sel', '4 rows, the last columns one by one'], ['f-fill2', 'the last rows, 8 columns at a time'], ['f-paper', 'the corner, one by one']]; L.forEach(([c, t], k) => { s += S.rect(290, 44 + k * 34, 18, 18, c) + S.text(318, 57 + k * 34, t); }); s += S.text(290, 190, 'T = 10: 8 = 4 · (T / 4) rows and 8 = 8 · (T / 8) columns in tiles', 'mut'); return S.svg(680, 210, s);
};
