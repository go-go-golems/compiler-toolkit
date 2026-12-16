// figs/18-migration/_lib.js — the helpers of figs/16-distributed/_lib.js, for Chapter 18: an arrow whose head is drawn as a
// path (so that every renderer orients it), a cross for a lost message, and number formatting.
const S = require('../_svg.js');
const r = S.r;
function head(x1, y1, x2, y2, cls = 'ink', size = 6) {
  const a = Math.atan2(y2 - y1, x2 - x1), w = size * 0.45;
  const bx = x2 - size * Math.cos(a), by = y2 - size * Math.sin(a);
  const p1 = [bx + w * Math.sin(a), by - w * Math.cos(a)], p2 = [bx - w * Math.sin(a), by + w * Math.cos(a)];
  return `<path d="M${r(x2)},${r(y2)} L${r(p1[0])},${r(p1[1])} L${r(p2[0])},${r(p2[1])} z" class="${/acc/.test(cls) ? 'f-acc' : /mut/.test(cls) ? 'f-mut' : 'f-ink'}"/>`;
}
function arrow(x1, y1, x2, y2, cls = 'ink', w = 1, size = 6) {
  const a = Math.atan2(y2 - y1, x2 - x1), ex = x2 - size * 0.8 * Math.cos(a), ey = y2 - size * 0.8 * Math.sin(a);
  return S.line(x1, y1, ex, ey, cls, w) + head(x1, y1, x2, y2, cls, size);
}
function cross(x, y, s = 5, cls = 'acc') { return S.line(x - s, y - s, x + s, y + s, cls, 1.6) + S.line(x - s, y + s, x + s, y - s, cls, 1.6); }
const fmt = (n) => Math.round(n).toLocaleString('en-US');
module.exports = { head, arrow, cross, fmt };
