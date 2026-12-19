// allocators.js — the workload of §7.3 replayed through one allocator, one operation per step. Left: the heap map so
// far (address upward, time to the right), drawn as Figure 7.2 draws it, and the extent. Right: the operation just done, the bytes live, the extent,
// the overhead against the peak so far, and the probes. Compare `firstfit` with `sizeclass` and `buddy`.
const D = require('book:lib/draw');
const M = require('book:lib/mem7');
const { workload } = require('book:lib/heap-07');
const C = D.C;

exports.meta = {
  title: 'Allocator race',
  chapter: '7',
  about: 'One allocation trace through bump, first fit, best fit, size classes, the buddy system or slabs: where each block goes, and what it costs in space and in search.',
  size: [640, 420],
  params: {
    allocator: { value: 'firstfit', options: ['bump', 'firstfit', 'bestfit', 'sizeclass', 'buddy', 'slab'] },
    step: { value: -1, min: -1, max: 862, step: 1, label: 'operation (−1 plays)' },
    rate: { value: 60, min: 1, max: 200, step: 1, label: 'operations per second' },
  },
};

exports.setup = ({ params }) => {
  const trace = workload(), r = M.replay(trace, params.allocator);
  // the largest extent of any allocator fixes the scale, so that switching allocators compares like with like
  const AM = Math.max(...Object.keys(M.ALLOCATORS).filter((k) => k !== 'bump').map((k) => M.replay(trace, k).peakExtent), r.peakExtent);
  return { trace, r, AM, n: trace.length };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, { r, trace } = S;
  const t = D.stepAt(env, S.n, env.params.rate);   // one step is one operation of the trace
  D.clear(ctx, w, h);
  D.text(ctx, `Allocator race · ${r.name}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `operation ${t} of ${trace.length}`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // heap map: address upward, time to the right
  const x0 = 40, gw = 380, y0 = 44, gh = 300, AM = S.AM, X = (s) => x0 + (s / trace.length) * gw, Y = (a) => y0 + gh - (a / AM) * gh;
  D.box(ctx, x0, y0, gw, gh, C.paper, C.hair);
  for (const b of r.blocks) if (b.to > t) D.box(ctx, X(Math.max(b.from, t)), Y(b.addr + b.given), Math.max(1, X(b.to) - X(Math.max(b.from, t))), Math.max(0.6, (b.given / AM) * gh), C.fill2, null);   // the rest of the run, faint
  for (const b of r.blocks) {
    if (b.from >= t) continue;
    const to = Math.min(b.to, t), xa = X(b.from), wd = Math.max(1, X(to) - xa);
    if (b.given > b.size) D.box(ctx, xa, Y(b.addr + b.given), wd, Math.max(0.6, ((b.given - b.size) / AM) * gh), C.mut, null);
    D.box(ctx, xa, Y(b.addr + b.size), wd, Math.max(0.6, (b.size / AM) * gh), C.ink, null);
  }
  // the extent so far
  ctx.strokeStyle = C.acc; ctx.lineWidth = 1.2; ctx.beginPath();
  r.series.slice(0, t).forEach((s, i) => { const x = X(i), y = Y(s.extent); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); ctx.stroke();
  for (const a of [0, AM / 2, AM]) D.text(ctx, `${Math.round(a / 1024)}K`, x0 - 4, Y(a) + 4, { align: 'right', size: 9.5, color: C.mut });
  D.text(ctx, 'as in Figure 7.2: black requested, grey rounding, red extent; later operations faint', x0, y0 + gh + 16, { size: 10, color: C.mut });
  // the panel: the last operation and the numbers so far
  const px = 440, s = t ? r.series[t - 1] : { live: 0, extent: 0, given: 0 }, e = t ? trace[t - 1] : null;
  D.label(ctx, 'last operation', px, 56);
  if (e) {
    const b = r.blocks.find((x) => x.id === e.id);
    D.text(ctx, e.op === 'a' ? `alloc ${e.size} → ${b.addr}` : `free block ${e.id} at ${b.addr}`, px, 74, { mono: true, size: 11, color: C.acc });
    if (e.op === 'a' && b.given !== b.size) D.text(ctx, `rounded up to ${b.given}`, px, 90, { size: 10.5, color: C.mut });
  } else D.text(ctx, 'none yet', px, 74, { color: C.mut });
  let peakLive = 0, peakExt = 0; for (const x of r.series.slice(0, t)) { peakLive = Math.max(peakLive, x.live); peakExt = Math.max(peakExt, x.extent); }
  const probes = r.blocks.filter((b) => b.from < t).length;
  const rows = [['bytes live', s.live], ['bytes given', s.given], ['extent', s.extent], ['peak live so far', peakLive], ['extent over peak', peakLive ? `${Math.round((peakExt / peakLive - 1) * 100)}%` : '–'],
    ['pages a linear memory needs', Math.ceil(peakExt / 65536)], ['allocations so far', probes]];
  D.label(ctx, 'so far', px, 124);
  rows.forEach(([a, v], i) => { D.text(ctx, a, px, 142 + i * 17, { size: 10.5, color: C.mut }); D.text(ctx, typeof v === 'number' ? v.toLocaleString('en-US') : v, w - 12, 142 + i * 17, { mono: true, size: 10.5, align: 'right', color: a === 'extent' ? C.acc : C.ink }); });
  D.label(ctx, 'over the whole trace', px, 280);
  D.text(ctx, `blocks examined per allocation ${(r.probes / r.allocs).toFixed(2)}`, px, 298, { size: 10.5 });
  D.text(ctx, `extent ${r.peakExtent.toLocaleString('en-US')} bytes`, px, 315, { size: 10.5, color: C.acc });
  D.text(ctx, `${Math.round(r.fragmentation * 100)}% over the peak of ${r.peakLive.toLocaleString('en-US')}`, px, 332, { size: 10.5 });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, 'The kernel keeps the allocator’s bookkeeping outside the region, so these numbers are the blocks alone.', 12, h - 16, { size: 10.5, color: C.mut });
};
