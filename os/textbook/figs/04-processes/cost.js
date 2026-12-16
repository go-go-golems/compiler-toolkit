// Figure 4.3 — the cost of the bounds-check pass. Left: hello's steps against string length n, measured unchecked,
// masked and checked, with the fitted lines. Right: the extra steps of the masked and checked builds, as a share of
// the unchecked run, for the programs that end normally.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine'), { os0 } = require('book:lib/os0');
const P = require('book:lib/programs'), P4 = require('book:lib/programs-04'), { sfi } = require('book:lib/sfi');
const helloN = (n) => P.hello.replace('"hello\\n"', `"${'x'.repeat(n)}"`);
const variant = (src, mode) => (mode === 'none' ? src : sfi(src, { mode }).src);
const steps = (src, mode, input = '') => os0(wat(variant(src, mode)), { input, fuel: 1e7 }).counters.steps;
const totalSteps = (mode) => { const m = new Machine(decode(wat(variant(P.total, mode))), {}); m.call('total', [16, 3]); m.run(); return m.counters.steps; };
const PROGS = [['hello', (m) => steps(P.hello, m)], ['upper', (m) => steps(P.upper, m, 'Hi, os-0!')], ['total', totalSteps], ['sort', (m) => steps(P4.sort, m, 'sandbox')]];
const runs = () => [...Array(13).keys()].map((n) => ({ n, none: steps(helloN(n), 'none'), mask: steps(helloN(n), 'mask'), check: steps(helloN(n), 'check') }));
module.exports = () => {
  let b = '';
  const L = { x: 50, y: 30, w: 300, h: 150 }, R = runs(), smax = 240;
  const X = (n) => L.x + (n / 12) * L.w, Y = (s) => L.y + L.h - (s / smax) * L.h;
  b += S.text(L.x, L.y - 14, 'hello: steps against string length n', 'lbl mut');
  for (const s of [0, 80, 160, 240]) b += S.line(L.x - 4, Y(s), L.x + L.w, Y(s), 'hair', 1) + S.text(L.x - 8, Y(s) + 4, s, 'mut', 'end');
  const fits = [['none', 12, 8, 'ink', 'f-ink'], ['mask', 14, 10, 'mut dash', 'f-mut'], ['check', 17, 13, 'acc', 'f-acc']];
  for (const [k, a, c, cls, fill] of fits) {
    b += S.line(X(0), Y(c), X(12), Y(12 * a + c), cls, 1);
    R.forEach((r) => { b += `<circle cx="${S.r(X(r.n))}" cy="${S.r(Y(r[k]))}" r="2.4" class="${fill}"/>`; });
  }
  b += S.text(X(12) + 4, Y(12 * 17 + 13) + 4, '17n + 13, checked', 'acc') + S.text(X(12) + 4, Y(12 * 14 + 10) + 10, '14n + 10, masked', 'mut') + S.text(X(12) + 4, Y(12 * 12 + 8) + 14, '12n + 8, unchecked', '');
  for (const n of [0, 6, 12]) b += S.text(X(n), L.y + L.h + 16, n, 'mut', 'middle');
  b += S.text(L.x + L.w, L.y + L.h + 30, 'n, bytes before the 0', 'mut', 'end');
  // right: extra steps as a share of the unchecked run
  const Q = { x: 500, y: 30, w: 160, h: 150 };
  b += S.text(Q.x - 40, Q.y - 14, 'extra steps over unchecked', 'lbl mut');
  const data = PROGS.map(([k, f]) => { const none = f('none'); return { k, none, mask: (f('mask') - none) / none, check: (f('check') - none) / none }; });
  const bw = 14, gap = 40, XB = (i) => Q.x + i * gap, YB = (v) => Q.y + Q.h - (v / 0.6) * Q.h;
  for (const v of [0, 0.2, 0.4, 0.6]) b += S.line(Q.x - 10, YB(v), Q.x + 4 * gap - 6, YB(v), 'hair', 1) + S.text(Q.x - 14, YB(v) + 4, `${Math.round(v * 100)}%`, 'mut', 'end');
  data.forEach((d, i) => {
    b += S.rect(XB(i), YB(d.mask), bw, YB(0) - YB(d.mask) + 0.01, 'f-mut', 'stroke="none"');
    b += S.rect(XB(i) + bw, YB(d.check), bw, YB(0) - YB(d.check) + 0.01, 'f-acc', 'stroke="none"');
    b += S.text(XB(i) + bw, Q.y + Q.h + 16, d.k, '', 'middle');
    b += S.text(XB(i) + bw, YB(d.check) - 4, `${Math.round(d.check * 100)}%`, 'acc', 'middle', 'font-size="10"');
  });
  b += S.rect(Q.x - 30, Q.y + Q.h + 28, 10, 10, 'f-mut', 'stroke="none"') + S.text(Q.x - 16, Q.y + Q.h + 37, 'masked', 'mut');
  b += S.rect(Q.x + 44, Q.y + Q.h + 28, 10, 10, 'f-acc', 'stroke="none"') + S.text(Q.x + 58, Q.y + Q.h + 37, 'checked', 'acc');
  return S.svg(680, L.y + L.h + 48, b);
};
module.exports.runs = runs; module.exports.programs = () => PROGS.map(([k, f]) => [k, f('none'), f('check'), f('mask')]);
if (require.main === module) process.stdout.write(module.exports());
