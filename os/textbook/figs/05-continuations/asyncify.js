// Figure 5.3 — what Asyncify costs against the number d of extra frames between _start and getc. Left: module sizes
// (lib/asyncified-05.js, made by binaryen's asyncify pass). Right: the steps one suspension and its resumption add on
// the teaching machine, under Asyncify (lib/asyncify-05.js) and under Machine.SUSPEND.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P5 = require('book:lib/programs-05');
const { asyncified, runAsyncify, runSuspend } = require('book:lib/asyncify-05');
const DS = [0, 1, 2, 3, 4, 8];
const measure = () => DS.map((d) => {
  const name = 'deep' + d, base = runAsyncify(asyncified(name), { initial: 'hi!' }), one = runAsyncify(asyncified(name), { chunks: ['hi!'] });
  const s0 = runSuspend(P5.deep(d), { initial: 'hi!' }), s1 = runSuspend(P5.deep(d), { chunks: ['hi!'] });
  return { d, src: wat(P5.deep(d)).length, o1: asyncified(name, 'o1').length, asy1: asyncified(name, 'asy1').length,
    perAsy: one.steps - base.steps, perSusp: s1.steps - s0.steps, saved: one.saved[0], crossings: one.crossings - base.crossings };
});
module.exports = () => {
  const M = measure();
  let b = '';
  const L = { x: 56, y: 30, w: 250, h: 150 }, R = { x: 400, y: 30, w: 250, h: 150 };
  const XL = (d) => L.x + (d / 8) * L.w, YL = (v) => L.y + L.h - (v / 2000) * L.h, XR = (d) => R.x + (d / 8) * R.w, YR = (v) => R.y + R.h - (v / 700) * R.h;
  b += S.text(L.x, L.y - 14, 'module size, bytes', 'lbl mut') + S.text(R.x, R.y - 14, 'steps added by one suspension', 'lbl mut');
  for (const v of [0, 500, 1000, 1500, 2000]) b += S.line(L.x - 4, YL(v), L.x + L.w, YL(v), 'hair', 1) + S.text(L.x - 8, YL(v) + 4, v, 'mut', 'end');
  for (const v of [0, 200, 400, 600]) b += S.line(R.x - 4, YR(v), R.x + R.w, YR(v), 'hair', 1) + S.text(R.x - 8, YR(v) + 4, v, 'mut', 'end');
  b += S.line(XL(0), YL(505), XL(8), YL(505 + 159 * 8), 'acc dash', 1);
  b += S.line(XR(0), YR(108), XR(8), YR(108 + 65 * 8), 'acc dash', 1);
  for (const m of M) {
    b += `<circle cx="${S.r(XL(m.d))}" cy="${S.r(YL(m.src))}" r="2.6" class="f-ink"/><circle cx="${S.r(XL(m.d))}" cy="${S.r(YL(m.o1))}" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="${S.r(XL(m.d))}" cy="${S.r(YL(m.asy1))}" r="2.6" class="f-acc"/>`;
    b += `<circle cx="${S.r(XR(m.d))}" cy="${S.r(YR(m.perAsy))}" r="2.6" class="f-acc"/><circle cx="${S.r(XR(m.d))}" cy="${S.r(YR(m.perSusp))}" r="2.6" class="f-ink"/>`;
  }
  b += S.text(XL(8) - 4, YL(505 + 159 * 8) - 10, 'Asyncify, -O1: 505 + 159d', 'acc', 'end');
  b += S.text(XL(8) - 4, YL(157) - 14, 'as assembled, and -O1 alone: about 109 + 6d', 'mut', 'end');
  b += S.text(XR(8) - 4, YR(108 + 65 * 8) - 10, 'Asyncify: 108 + 65d', 'acc', 'end');
  b += S.text(XR(8) - 4, YR(0) - 10, 'Machine.SUSPEND: 0', '', 'end');
  for (const d of [0, 2, 4, 6, 8]) { b += S.text(XL(d), L.y + L.h + 16, d, 'mut', 'middle') + S.text(XR(d), R.y + R.h + 16, d, 'mut', 'middle'); }
  b += S.text(L.x + L.w, L.y + L.h + 30, 'd, extra frames', 'mut', 'end') + S.text(R.x + R.w, R.y + R.h + 30, 'd, extra frames', 'mut', 'end');
  return S.svg(680, L.y + L.h + 40, b);
};
module.exports.measure = measure;
if (require.main === module) process.stdout.write(module.exports());
