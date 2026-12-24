// Figure 2.2: the first 35 bytes of digits.onnx, split into fields by lib/protobuf.js.
const S = require('../_svg.js'), D = require('book:lib/digits'), { walk } = require('book:lib/onnx-fields');
module.exports = () => {
  const b = D.onnx(), N = 35, c = 18.4, x0 = 18, y = 46, X = (i) => x0 + i * c; let s = '';
  const f = walk(b).filter((f) => f.start < N);
  for (let i = 0; i < N; i++) { const own = f.filter((g) => i >= g.start && i < (g.sub ? g.body : g.end)).pop(); const tag = i === own.start, len = !tag && own.wire === 2 && i < own.body;
    s += S.rect(X(i), y, c, 24, tag ? 'f-ink' : len ? 'f-fill2' : 'f-paper') + `<text x="${S.r(X(i) + c / 2)}" y="${y + 16}" text-anchor="middle" font-size="10.5" ${S.mono}${tag ? ' class="f-paper"' : ''}>${b[i].toString(16).padStart(2, '0')}</text>`;
    if (own.wire === 2 && !own.sub && i >= own.body) s += S.text(X(i) + c / 2, y - 6, String.fromCharCode(b[i]), 'mut', 'middle'); }
  const lab = [[0, 'field 1, ir_version = 8', 1], [2, 'field 2, producer_name', 0], [11, 'field 3, producer_version', 0], [19, 'field 7, graph: 10,013 bytes follow', 3], [22, 'field 1 of the graph: a node, 46 bytes', 2], [24, 'field 1 of the node: input "image"', 1], [31, 'field 1 again: input "W1"', 0]];
  for (const [i, t, row] of lab) { const x = X(i) + c / 2, yy = y + 44 + 18 * row, right = i > 28; s += S.line(x, y + 24, x, yy - 9, 'acc', 0.9) + S.text(right ? x + 8 : x - 4, yy, t, '', right ? 'end' : 'start'); }
  s += S.rect(18, 158, 12, 12, 'f-ink') + S.text(36, 168, 'tag: field number × 8 + wire type', 'mut') + S.rect(238, 158, 12, 12, 'f-fill2') + S.text(256, 168, 'length', 'mut') + S.rect(320, 158, 12, 12, 'f-paper') + S.text(338, 168, 'value', 'mut');
  return S.svg(680, 178, s);
};
