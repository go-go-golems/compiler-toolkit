// Figure 17.2 — who holds each channel end after every event of the reply exchange, under linear and alias ends,
// from traced runs of OS-9 (lib/scenarios-17.js).
const S = require('../_svg.js');
const SC = require('book:lib/scenarios-17');
const NAMES = ['request !', 'request ?', 'reply !', 'reply ?'];
module.exports = () => {
  let b = '', y = 10;
  for (const ends of ['linear', 'alias']) {
    const os = SC.reply({ ends, trace: true }), T = os.trace, x0 = 110, cw = Math.min(24, 540 / T.length), names = Object.fromEntries(os.procs.map((p) => [p.pid, p.name]));
    b += S.text(16, y + 12, `ends: ${ends}`, 'b');
    b += S.text(x0 + T.length * cw, y + 12, `client writes ${JSON.stringify(os.text('alpha'))}`, 'mut', 'end');
    NAMES.forEach((nm, e) => {
      const ry = y + 22 + e * 22;
      b += S.text(16, ry + 14, `end ${e}: ${nm}`, '', 'start', 'font-size="10"');
      T.forEach((s, k) => {
        const o = s.owners[e], x = x0 + k * cw; if (!o) return;          // the end does not exist yet
        const n = o.holders.length, who = o.holders.map((h) => names[h][0]).join('+');
        if (o.flying) b += S.rect(x + 1, ry + 2, cw - 2, 16, 'f-fill2', 'stroke-width="0"') + (n ? S.text(x + cw / 2, ry + 14, who, n > 1 ? 'acc' : '', 'middle', 'font-size="9"') : '');
        else if (n === 1) b += S.rect(x + 1, ry + 2, cw - 2, 16, 'f-paper') + S.text(x + cw / 2, ry + 14, who, '', 'middle', 'font-size="9"');
        else if (n >= 2) b += S.rect(x + 1, ry + 2, cw - 2, 16, 'f-sel acc', 'stroke-width="1"') + S.text(x + cw / 2, ry + 14, who, 'acc', 'middle', 'font-size="8"');
        else b += S.line(x + 3, ry + 10, x + cw - 3, ry + 10, 'hair', 1);
      });
    });
    y += 22 + 4 * 22 + 18;
  }
  const L = 110; b += S.rect(L, y, 14, 12, 'f-fill2', 'stroke-width="0"') + S.text(L + 20, y + 10, 'in flight', 'mut', 'start', 'font-size="10"');
  b += S.rect(L + 80, y, 14, 12, 'f-paper') + S.text(L + 100, y + 10, 'held by c (client) or s (server)', 'mut', 'start', 'font-size="10"');
  b += S.rect(L + 270, y, 14, 12, 'f-sel acc', 'stroke-width="1"') + S.text(L + 290, y + 10, 'two holders', 'mut', 'start', 'font-size="10"');
  b += S.line(L + 370, y + 6, L + 384, y + 6, 'hair', 1) + S.text(L + 390, y + 10, 'none; one column per event', 'mut', 'start', 'font-size="10"');
  return S.svg(680, y + 20, b);
};
if (require.main === module) process.stdout.write(module.exports());
