// Figure 7.6 — what fork copies: touch(8, k) on the Paging kernel, for k = 0 to 8 pages written by the parent after
// the fork, with copy-on-write and with an eager copy (lib/mem7.js). Bytes copied and the most frames in use at once.
const S = require('../_svg.js');
const M = require('book:lib/mem7'), Q = require('book:lib/programs-07');
const KS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const data = () => KS.map((k) => { const run = (cow) => { const p = new M.Paging({ cow }); p.spawn(Q.touch(8, k)); return p.run().stats; }; const c = run(true), e = run(false); return { k, cow: c.bytesCopied, eager: e.bytesCopied, cowFrames: c.peakFrames, eagerFrames: e.peakFrames }; });
module.exports = () => {
  const D = data(), x0 = 70, w = 250, h = 160, y0 = 30, X = (k) => x0 + (k / 8) * w;
  let b = '';
  const panel = (ox, title, key1, key2, ym, ticks, fmt) => {
    const Y = (v) => y0 + h - (v / ym) * h;
    b += S.text(ox, 16, title, 'lbl mut');
    for (const v of ticks) b += S.line(ox - 4, Y(v), ox + w, Y(v), 'hair', 1) + S.text(ox - 8, Y(v) + 4, fmt(v), 'mut', 'end', 'font-size="9.5"');
    const line = (key, cls) => `<polyline points="${D.map((d) => `${S.r(ox + (d.k / 8) * w)},${S.r(Y(d[key]))}`).join(' ')}" fill="none" class="${cls}" stroke-width="1.4"/>` + D.map((d) => `<circle cx="${S.r(ox + (d.k / 8) * w)}" cy="${S.r(Y(d[key]))}" r="2.6" class="${cls === 'acc' ? 'f-acc' : 'f-ink'}"/>`).join('');
    b += line(key2, 'ink') + line(key1, 'acc');
    for (const k of [0, 2, 4, 6, 8]) b += S.text(ox + (k / 8) * w, y0 + h + 16, k, 'mut', 'middle');
    b += S.text(ox + w / 2, y0 + h + 32, 'k, pages the parent writes after the fork', 'mut', 'middle');
  };
  panel(x0, 'bytes copied', 'cow', 'eager', 524288, [0, 131072, 262144, 393216, 524288], (v) => v.toLocaleString('en-US'));
  panel(x0 + w + 80, 'frames in use at most', 'cowFrames', 'eagerFrames', 16, [0, 4, 8, 12, 16], (v) => v);
  b += S.text(x0 + 10, y0 + 18, 'eager copy: 524,288', 'ink', 'start', 'font-size="9.5"') + S.text(X(4.4), y0 + h - (D[4].cow / 524288) * h + 16, 'copy-on-write: 65,536 k', 'acc', 'start', 'font-size="9.5"');
  const x2 = x0 + w + 80;
  b += S.text(x2 + 10, y0 + 18, 'eager copy: 16', 'ink', 'start', 'font-size="9.5"') + S.text(x2 + (4.4 / 8) * w, y0 + h - (12 / 16) * h + 16, 'copy-on-write: 8 + k', 'acc', 'start', 'font-size="9.5"');
  return S.svg(680, y0 + h + 42, b);
};
module.exports.data = data;
if (require.main === module) process.stdout.write(module.exports());
