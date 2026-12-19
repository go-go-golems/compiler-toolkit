// Figure 2.4 — instrumentation: Mid's profileMid pass (mode 'blocks') adds a 64-bit counter per basic block to total,
// in the program's own memory. Left: the four counters after total(16, n) for n = 0…8, read back with readProfile.
// Right: the size of the function before and after the pass, in Mid values.
const S = require('../_svg.js');
const CTK = require('book:lib/ctk'), { wat } = require('book:lib/wat'), P = require('book:lib/programs');
function run(n) {
  const c = CTK.lift(wat(P.total)), before = c.ir.fn('f0').values().length;
  const layout = CTK.profileMid(c.ir, c.module, { mode: 'blocks' }), after = c.ir.fn('f0').values().length;
  const inst = CTK.instantiate(c, () => undefined), result = inst.invoke('total', [16, n])[0];
  const mem = inst.export('memory').value, prof = CTK.readProfile(layout, mem.u8.subarray(layout.base, layout.base + layout.bytes));
  const count = Object.fromEntries(layout.blocks.map((b) => [b.name, (prof.blocks.find((x) => x.block === b.name) || { count: 0 }).count]));
  return { n, result, count, before, after, calls: prof.functions[0].calls };
}
module.exports = () => {
  const runs = [...Array(9).keys()].map(run);
  const L = { x: 50, y: 30, w: 360, h: 150 }, X = (n) => L.x + (n / 8) * L.w, Y = (c) => L.y + L.h - (c / 10) * L.h;
  let s = S.text(L.x, 16, 'block counts after total(16, n)', 'lbl mut');
  for (const c of [0, 5, 10]) s += S.line(L.x - 4, Y(c), L.x + L.w, Y(c), 'hair', 1) + S.text(L.x - 8, Y(c) + 4, c, 'mut', 'end');
  for (const n of [0, 4, 8]) s += S.text(X(n), L.y + L.h + 16, n, 'mut', 'middle');
  s += S.text(L.x + L.w, L.y + L.h + 30, 'n, words summed', 'mut', 'end');
  const series = [['loop1', 'acc', 'loop1 = n + 1'], ['next2', 'ink', 'next2 = n'], ['entry', 'mut dash', 'entry = end3 = 1']];
  for (const [b, cls, lab] of series) {
    s += `<polyline points="${runs.map((r) => `${S.r(X(r.n))},${S.r(Y(r.count[b]))}`).join(' ')}" fill="none" class="${cls}" stroke-width="1.6"/>`;
    for (const r of runs) s += `<circle cx="${S.r(X(r.n))}" cy="${S.r(Y(r.count[b]))}" r="2.4" class="${cls.startsWith('acc') ? 'f-acc' : cls.startsWith('mut') ? 'f-mut' : 'f-ink'}"/>`;
    const last = runs[8]; s += S.text(X(8) + 8, Y(last.count[b]) + 4, lab, cls.startsWith('acc') ? 'acc' : cls.startsWith('mut') ? 'mut' : '');
  }
  // right: values before and after
  const r0 = runs[0], bx = 540, bw = 46, sc = 3;
  s += S.text(bx - 40, 16, 'Mid values in total', 'lbl mut');
  s += S.rect(bx - 30, L.y + L.h - r0.before * sc, bw, r0.before * sc, 'f-fill2') + S.text(bx - 30 + bw / 2, L.y + L.h - r0.before * sc - 6, r0.before, '', 'middle');
  s += S.rect(bx + 40, L.y + L.h - r0.after * sc, bw, r0.after * sc, 'f-sel acc', 'stroke-width="1"') + S.text(bx + 40 + bw / 2, L.y + L.h - r0.after * sc - 6, r0.after, 'acc', 'middle');
  s += S.text(bx - 30 + bw / 2, L.y + L.h + 16, 'before', 'mut', 'middle') + S.text(bx + 40 + bw / 2, L.y + L.h + 16, 'after', 'mut', 'middle');
  s += S.text(bx - 40, L.y + L.h + 34, `5 values per counter × ${(r0.after - r0.before) / 5} counters`, 'mut');
  return S.svg(680, L.y + L.h + 44, s);
};
module.exports.runs = () => [...Array(9).keys()].map(run);
if (require.main === module) process.stdout.write(module.exports());
