// Figure 15.3: what happens after one changed bit, without the checksum.
const S = require('../_svg.js'), D = require('book:lib/measured').file.damage;
module.exports = () => {
  const rows = [['refused while loading', D.refused, 'f-fill2'], ['stopped during a request', D.trap, 'f-fill2'], ['no difference at all', D.same, 'f-fill'], ['the scores are a little off', D.off, 'f-sel'], ['wrong answers', D.wrong, 'f-acc']]; let s = '', y = 10; for (const [t, n, c] of rows) { const w = 400 * n / D.tries; s += S.text(190, y + 14, t, c === 'f-acc' ? 'b acc' : '', 'end') + S.rect(200, y, Math.max(1, w), 19, c) + S.text(208 + w, y + 14, `${n.toLocaleString('en')} of ${D.tries.toLocaleString('en')}`, 'mut'); y += 27; } return S.svg(680, y, s);
};
