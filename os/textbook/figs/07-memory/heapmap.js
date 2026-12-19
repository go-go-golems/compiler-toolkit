// Figure 7.2 — heap maps: where three allocators put every block of the workload (lib/heap-07.js), address against
// time. Black: the bytes requested; grey: the bytes the allocator rounded the block up to; red: the extent, the
// highest address handed out so far, which is the size a linear memory must be.
const S = require('../_svg.js');
const { workload } = require('book:lib/heap-07'), M = require('book:lib/mem7');
const SHOW = ['firstfit', 'sizeclass', 'buddy'];
module.exports = () => {
  const tr = workload(), N = tr.findIndex((e) => e.cleanup), runs = SHOW.map((k) => M.replay(tr, k));   // drawn up to the final frees
  const AM = Math.ceil(Math.max(...runs.map((r) => r.peakExtent)) / 16384) * 16384;
  const x0 = 40, w = 600, ph = 84, gap = 40, X = (t) => Math.round(x0 + (Math.min(t, N) / N) * w);
  let b = '', y0 = 26;
  for (const r of runs) {
    const Y = (a) => Math.round((y0 + ph - (a / AM) * ph) * 10) / 10;
    b += S.text(x0, y0 - 8, r.name, 'b') + S.text(x0 + 80, y0 - 8, `extent ${r.peakExtent.toLocaleString('en-US')} bytes`, 'acc') + S.text(x0 + 230, y0 - 8, `${Math.round(r.fragmentation * 100)}% more than the peak of live bytes`, 'mut');
    b += S.rect(x0, y0, w, ph, 'f-paper', 'stroke="currentColor" stroke-width="0.4"');
    let given = '', asked = '';
    for (const bl of r.blocks.filter((bl) => bl.from < N)) {
      const xa = X(bl.from), xb = Math.max(xa + 1, X(bl.to)), hg = Math.max(0.4, (bl.given / AM) * ph), ha = Math.max(0.4, (bl.size / AM) * ph);
      if (bl.given - bl.size >= 16) given += `M${xa} ${S.r(Y(bl.addr + bl.given))}h${xb - xa}v${S.r(hg)}h${xa - xb}z`;   // rounding worth drawing
      asked += `M${xa} ${S.r(Y(bl.addr + bl.size))}h${xb - xa}v${S.r(ha)}h${xa - xb}z`;
    }
    b += `<path d="${given}" class="f-mut" stroke="none"/><path d="${asked}" class="f-ink" stroke="none"/>`;
    // the extent over time
    const pts = []; let last = -1; r.series.slice(0, N).forEach((s, t) => { if (s.extent !== last || t === N - 1) { pts.push(`${X(t)},${S.r(Y(s.extent))}`); last = s.extent; } });
    b += `<polyline points="${pts.join(' ')}" fill="none" class="acc" stroke-width="1.1"/>`;
    for (const a of [0, AM / 2, AM]) b += S.text(x0 + w + 4, Y(a) + 3, `${Math.round(a / 1024)}K`, 'mut', 'start', 'font-size="9"');
    y0 += ph + gap;
  }
  b += S.text(x0 + w / 2, y0 - gap + 18, `operations 0 to ${N}, up to the final frees; address upward`, 'mut', 'middle');
  return S.svg(680, y0 - gap + 26, b);
};
module.exports.runs = () => SHOW.map((k) => M.replay(workload(), k));
if (require.main === module) process.stdout.write(module.exports());
