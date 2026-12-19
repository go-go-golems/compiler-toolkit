// Figure 3.5 — cat on notes.txt with buffers of 1 to 256 bytes, run on OS-1 and the teaching machine. Left:
// crossings measured (dots), the formula 2⌈L/B⌉ + 4 (red), bytes copied (dashed, constant). Right: bytes per crossing.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat');
const { OS1, TREE } = require('book:lib/os1');
const P3 = require('book:lib/programs-03');

const SIZES = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 171, 192, 256];
const measure = (sizes = SIZES) => { const os = new OS1(); return sizes.map((B) => ({ B, ...os.spawn(wat(P3.cat({ size: B })), { personality: 'posix' }).counters })); };

module.exports = () => {
  const L = TREE['/home/ada/notes.txt'].length, p = '/home/ada/notes.txt'.length;
  const runs = measure();
  const lx = (B, X) => X.x + (Math.log2(B) / 8) * X.w;
  let b = '';
  // left: crossings and bytes copied against B
  const A = { x: 56, y: 34, w: 270, h: 190 }, ymax = 400, Y = (v) => A.y + A.h - (v / ymax) * A.h;
  b += S.text(A.x - 40, 18, 'crossings and bytes copied against buffer size B', 'lbl mut');
  for (const v of [0, 100, 200, 300, 400]) b += S.line(A.x - 4, Y(v), A.x + A.w, Y(v), 'hair', 1) + S.text(A.x - 8, Y(v) + 4, v, 'mut', 'end');
  for (let k = 0; k <= 8; k++) b += S.text(A.x + (k / 8) * A.w, A.y + A.h + 16, 2 ** k, 'mut', 'middle');
  b += S.text(A.x + A.w, A.y + A.h + 32, 'B, bytes per read (log scale)', 'mut', 'end');
  // the formula, as a step function over every integer B
  let d = ''; for (let B = 1; B <= 256; B++) { const c = 2 * Math.ceil(L / B) + 4; d += `${d ? 'L' : 'M'}${S.r(lx(B, A))},${S.r(Y(c))} `; }
  b += S.path(d, 'acc', 1.2);
  b += S.line(A.x, Y(p + 2 * L), A.x + A.w, Y(p + 2 * L), 'ink dash', 1.2);
  b += S.text(lx(1.6, A), Y(p + 2 * L) - 6, `bytes copied = p + 2L = ${p + 2 * L}, for every B`, '', 'start');
  runs.forEach((r) => { b += `<circle cx="${S.r(lx(r.B, A))}" cy="${S.r(Y(r.crossings))}" r="2.6" class="f-ink"/>`; });
  b += S.text(lx(6, A), Y(150), 'crossings = 2⌈L/B⌉ + 4', 'acc');
  b += S.text(lx(6, A), Y(150) + 14, `L = ${L}, p = ${p}`, 'mut');
  // right: bytes per crossing
  const R = { x: 410, y: 34, w: 250, h: 190 }, rmax = 70, YR = (v) => R.y + R.h - (v / rmax) * R.h;
  b += S.text(R.x - 36, 18, 'bytes copied per crossing', 'lbl mut');
  for (const v of [0, 20, 40, 60]) b += S.line(R.x - 4, YR(v), R.x + R.w, YR(v), 'hair', 1) + S.text(R.x - 8, YR(v) + 4, v, 'mut', 'end');
  for (let k = 0; k <= 8; k++) b += S.text(R.x + (k / 8) * R.w, R.y + R.h + 16, 2 ** k, 'mut', 'middle');
  b += S.text(R.x + R.w, R.y + R.h + 32, 'B (log scale)', 'mut', 'end');
  let d2 = ''; for (let B = 1; B <= 256; B++) { const v = (p + 2 * L) / (2 * Math.ceil(L / B) + 4); d2 += `${d2 ? 'L' : 'M'}${S.r(lx(B, R))},${S.r(YR(v))} `; }
  b += S.path(d2, 'acc', 1.2);
  runs.forEach((r) => { b += `<circle cx="${S.r(lx(r.B, R))}" cy="${S.r(YR(r.copied / r.crossings))}" r="2.6" class="f-ink"/>`; });
  const first = runs[0], last = runs[runs.length - 1];
  b += S.text(lx(1, R) + 4, YR(first.copied / first.crossings) - 26, `${(first.copied / first.crossings).toFixed(2)} at B = 1`, 'mut');
  b += S.text(lx(256, R) - 4, YR(last.copied / last.crossings) - 10, `${(last.copied / last.crossings).toFixed(1)} for B ≥ ${L}`, 'mut', 'end');
  b += S.line(lx(L, R), R.y, lx(L, R), R.y + R.h, 'mut dot', 1);
  b += S.line(lx(L, A), A.y, lx(L, A), A.y + A.h, 'mut dot', 1);
  b += S.text(lx(L, A) - 4, A.y + A.h - 26, `B = L = ${L}`, 'mut', 'end');
  return S.svg(680, A.y + A.h + 42, b);
};
module.exports.measure = measure;
module.exports.SIZES = SIZES;
if (require.main === module) process.stdout.write(module.exports());
