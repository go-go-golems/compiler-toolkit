// Figure 14.1: when the blocks of the first three convolutions are needed.
const S = require('../_svg.js'), F = require('book:lib/final'), M = require('book:lib/memory');
module.exports = () => {
  const p = F.program(), life = M.lifetimes(p), T = 13, X = (t) => 190 + t * 35, short = (n) => n.replace('convolution', 'conv').replace('preparation', 'prep.'); let s = '', y = 58;
  const groups = [[0, 0, 'prep.'], [1, 1, '1'], [2, 6, 'convolution 2'], [7, 11, 'convolution 3'], [12, 12, '4']]; for (const [a, b, n] of groups) s += S.rect(X(a) + 1, 18, X(b + 1) - X(a) - 2, 18, 'f-fill2') + S.text((X(a) + X(b + 1)) / 2, 31, n, '', 'middle', 'font-size="10.5"'); s += S.text(14, 31, 'calls', 'lbl mut');
  const rows = p.blocks.map((b, i) => ({ b, i })).filter(({ b, i }) => b.kind !== 'weight' && life[i][0] < T - 1).sort((q, r) => life[q.i][0] - life[r.i][0] || q.i - r.i);
  for (const { b, i } of rows) { const [f, t] = life[i], cut = Math.min(t, T - 1), work = b.kind === 'workspace'; s += S.text(182, y + 4, short(b.name), i === 5 ? 'b acc' : '', 'end') + S.rect(X(f) + 2, y - 7, X(cut + 1) - X(f) - 4, 14, i === 5 ? 'f-acc' : work ? 'f-fill' : 'f-ink') + S.text(X(cut + 1) + 4, y + 4, `${(b.bytes / 1024).toFixed(0)} KB${t > cut ? ' …' : ''}`, 'mut', 'start', 'font-size="10"'); y += 19; }
  for (let t = 0; t <= T; t++) s += S.line(X(t), 40, X(t), y - 8, 'hair'); return S.svg(700, y + 4, s);
};
