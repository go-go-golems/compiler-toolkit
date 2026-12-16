// Figure 1.5 — the cost model on hello. Left: operand stack depth after every step of one run on the teaching machine,
// with each crossing marked. Right: steps and crossings against the length n of the string, measured for n = 0…12.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs'), { os0 } = require('book:lib/os0');
const helloN = (n) => P.hello.replace('"hello\\n"', `"${'x'.repeat(n)}"`);
module.exports = () => {
  const r = os0(wat(P.hello), { trace: true }), E = r.events;
  let b = '';
  // left panel: depth over steps
  const L = { x: 44, y: 30, w: 330, h: 120 }, X = (k) => L.x + (k / E.length) * L.w, Y = (d) => L.y + L.h - d * (L.h / 2.4);
  b += S.text(L.x, L.y - 12, 'hello: stack depth after each step', 'lbl mut');
  for (const d of [0, 1, 2]) b += S.line(L.x - 4, Y(d), L.x + L.w, Y(d), 'hair', 1) + S.text(L.x - 8, Y(d) + 4, d, 'mut', 'end');
  let pts = []; E.forEach((e, k) => { pts.push(`${S.r(X(k))},${S.r(Y(e.stack.length))}`, `${S.r(X(k + 1))},${S.r(Y(e.stack.length))}`); });
  b += `<polyline points="${pts.join(' ')}" fill="none" class="ink" stroke-width="1.2"/>`;
  const calls = E.map((e, k) => (e.crossing ? k : -1)).filter((k) => k >= 0);
  for (const k of calls) b += S.line(X(k + 0.5), L.y + L.h + 4, X(k + 0.5), L.y + L.h + 14, 'acc', 1.6);
  b += S.line(L.x, L.y + L.h + 4, L.x, L.y + L.h + 14, 'acc', 1.6);
  for (const k of [0, 40, 80]) b += S.text(X(k), L.y + L.h + 28, k === 80 ? '80 steps' : k, 'mut', k === 80 ? 'end' : 'middle');
  b += S.text(L.x, L.y + L.h + 46, `${r.counters.crossings} crossings (red): the host's call of _start, then putc six times`, 'mut');
  // right panel: steps against n
  const R = { x: 446, y: 30, w: 210, h: 120 }, ns = [...Array(13).keys()];
  const runs = ns.map((n) => os0(wat(helloN(n))).counters);
  const smax = 160, XR = (n) => R.x + (n / 12) * R.w, YR = (s) => R.y + R.h - (s / smax) * R.h;
  b += S.text(R.x, R.y - 12, 'steps against string length n', 'lbl mut');
  for (const s of [0, 80, 160]) b += S.line(R.x - 4, YR(s), R.x + R.w, YR(s), 'hair', 1) + S.text(R.x - 8, YR(s) + 4, s, 'mut', 'end');
  b += S.line(XR(0), YR(8), XR(12), YR(12 * 12 + 8), 'acc dash', 1);
  runs.forEach((c, n) => { b += `<circle cx="${S.r(XR(n))}" cy="${S.r(YR(c.steps))}" r="2.6" class="f-ink"/>`; });
  for (const n of [0, 6, 12]) b += S.text(XR(n), R.y + R.h + 16, n, 'mut', 'middle');
  b += S.text(R.x + R.w, R.y + R.h + 30, 'n, bytes before the 0', 'mut', 'end');
  b += S.text(XR(1.2), YR(140), 'steps = 12n + 8', 'acc');
  b += S.text(XR(1.2), YR(124), 'crossings = n + 1', 'mut');
  return S.svg(680, L.y + L.h + 56, b);
};
module.exports.runs = () => [...Array(13).keys()].map((n) => os0(wat(helloN(n))).counters);
if (require.main === module) process.stdout.write(module.exports());
