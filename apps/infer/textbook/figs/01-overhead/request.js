// Figure 1.1: test image 7 on its way through the five operators, from the real weights.
const S = require('../_svg.js'), D = require('book:lib/digits'), { call } = require('book:lib/eager'), T = require('book:lib/tensor');
module.exports = () => {
  const { W1, b1, W2, b2 } = D.weights, x = D.image(7);
  const h0 = call('matmul', x, W1), h1 = call('add', h0, b1), h = call('relu', h1), o0 = call('matmul', h, W2), y = call('add', o0, b2);
  let s = ''; const c = 13, X0 = 14, Y0 = 46;
  s += S.text(X0, 22, 'x', 'b') + S.text(X0 + 14, 22, '[1, 64]', 'mut');
  for (let r = 0; r < 8; r++) for (let k = 0; k < 8; k++) { const v = x.data[8 * r + k]; s += `<rect x="${X0 + c * k}" y="${Y0 + c * r}" width="${c}" height="${c}" class="f-paper"/>`; if (v) s += `<rect x="${X0 + c * k}" y="${Y0 + c * r}" width="${c}" height="${c}" class="f-ink" fill-opacity="${v.toFixed(2)}"/>`; }
  s += `<rect x="${X0}" y="${Y0}" width="${8 * c}" height="${8 * c}" fill="none" class="hair" stroke-width="1"/>`;
  s += S.text(X0, Y0 + 8 * c + 16, 'an 8 × 8 picture,', 'mut') + S.text(X0, Y0 + 8 * c + 30, 'read row by row', 'mut');
  const bars = (t, x0, name, shape, n, scale, best = -1) => {
    const hgt = 4.6 * 32, bh = hgt / n, mid = x0 + 40; let q = S.text(x0, 22, name, 'b') + S.text(x0 + 8 * name.length + 4, 22, shape, 'mut');
    q += S.line(mid, Y0 - 6, mid, Y0 + hgt + 2, 'hair');
    for (let j = 0; j < n; j++) { const v = t.data[j] * scale, w = Math.max(-40, Math.min(40, v)); q += `<rect x="${S.r(Math.min(mid, mid + w))}" y="${S.r(Y0 - 4 + bh * j)}" width="${S.r(Math.max(0.6, Math.abs(w)))}" height="${S.r(bh - 1)}" class="${j === best ? 'f-acc' : 'f-ink'}"/>`; if (n === 10) q += S.text(x0 + 88, Y0 + bh * j + 7, `${j}: ${t.data[j].toFixed(1)}`, j === best ? 'acc' : 'mut', 'start', 'font-size="10"'); }
    return q;
  };
  s += bars(h1, 218, 'h1', '[1, 32]', 32, 7) + bars(h, 368, 'h', '[1, 32]', 32, 7) + bars(y, 520, 'y', '[1, 10]', 10, 2.2, T.argmax(y));
  s += S.arrow(128, 106, 212, 106) + S.text(170, 86, 'matmul W1', '', 'middle') + S.text(170, 99, 'add b1', '', 'middle');
  s += S.arrow(306, 106, 362, 106) + S.text(334, 99, 'relu', '', 'middle');
  s += S.arrow(456, 106, 514, 106) + S.text(484, 86, 'matmul W2', '', 'middle') + S.text(484, 99, 'add b2', '', 'middle');
  return S.svg(680, 212, s);
};
