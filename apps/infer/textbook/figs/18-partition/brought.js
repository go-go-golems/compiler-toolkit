// Figure 18.1: the network with four operators that the compiler does not have.
const S = require('../_svg.js'), T = require('./_strip.js');
module.exports = () => {
  const y = 44, h = 74, { s: boxes, at, end } = T.row(y, h, null), from = T.ops.findIndex((v, i) => v.kind === 'hardswish' && i > 4), to = T.ops.findIndex((v) => v.args.filter((a) => !a.is('weight')).length === 2), mid = (T.W - 3) / 2; let s = boxes; s += S.path(`M${at[from] + mid},${y} V22 H${at[to] + mid} V${y - 6}`) + S.arrow(at[to] + mid, y - 8, at[to] + mid, y - 1) + S.text((at[from] + at[to]) / 2 + mid, 16, 'shortcut', 'mut', 'middle');
  const show = (i, t) => S.line(at[i] + T.W - 3, y + h, at[i] + T.W - 3, y + h + 8, 'mut') + S.text(at[i] + T.W - 3, y + h + 22, t, 'mut', 'middle', 'font-size="10"'); s += show(0, '1 × 32 × 32') + show(3, '8 × 32 × 32') + show(7, '16 × 16 × 16') + show(12, '16 × 8 × 8') + show(16, '32') + S.text(end, y + h + 22, '10', 'mut', 'end', 'font-size="10"'); return S.svg(end + 14, 146, s);
};
