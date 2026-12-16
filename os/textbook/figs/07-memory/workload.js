// Figure 7.1 — the allocation workload of §7.3 (lib/heap-07.js), drawn as the program sees it: every block from its
// allocation to its free, at the height of its size, and the bytes live after each operation.
const S = require('../_svg.js');
const { workload } = require('book:lib/heap-07');
const KINDS = [['node', 'nodes (24, 32, 48 bytes); half die before the late records', 'ink'], ['record', 'records (136 to 520 bytes), short lives', 'mut'], ['late', 'late records (72, 96 bytes)', 'ink'], ['buffer', 'buffers (1,500 to 4,096 bytes)', 'acc']];
module.exports = () => {
  const tr = workload(), N = tr.length, born = new Map(), spans = [];
  tr.forEach((e, t) => { if (e.op === 'a') born.set(e.id, { t, size: e.size, tag: e.tag, id: e.id }); else { const b = born.get(e.id); spans.push({ ...b, to: t }); } });
  const x0 = 60, w = 600, X = (t) => x0 + (t / N) * w;
  // top: live bytes
  const h1 = 90, y1 = 28; let live = 0, peak = 0; const pts = [];
  const size = new Map(tr.filter((e) => e.op === 'a').map((e) => [e.id, e.size]));
  tr.forEach((e, t) => { live += e.op === 'a' ? e.size : -size.get(e.id); peak = Math.max(peak, live); pts.push([t, live]); });
  const YM = 70000, Y1 = (v) => y1 + h1 - (v / YM) * h1;
  let b = S.text(x0, 14, 'bytes live after each operation', 'lbl mut');
  for (const v of [0, 35000, 70000]) b += S.line(x0 - 4, Y1(v), x0 + w, Y1(v), 'hair', 1) + S.text(x0 - 8, Y1(v) + 4, v.toLocaleString('en-US'), 'mut', 'end', 'font-size="9.5"');
  b += `<polyline points="${pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1).map(([t, v]) => `${S.r(X(t))},${S.r(Y1(v))}`).join(' ')}" fill="none" class="ink" stroke-width="1.2"/>`;
  const pk = pts.find(([, v]) => v === peak);
  b += S.text(X(pk[0]) - 6, Y1(peak) + 4, `peak ${peak.toLocaleString('en-US')}`, 'acc', 'end', 'font-size="9.5"');
  // bottom: each block as a line from allocation to free, at log height of its size
  const y2 = 150, h2 = 150, LS = (s) => y2 + h2 - ((Math.log2(s) - 4) / (12.2 - 4)) * h2;
  b += S.text(x0, y2 - 12, 'every block: from allocation to free, at the height of its size', 'lbl mut');
  for (const s of [16, 64, 256, 1024, 4096]) b += S.line(x0 - 4, LS(s), x0 + w, LS(s), 'hair', 1) + S.text(x0 - 8, LS(s) + 4, s, 'mut', 'end', 'font-size="9.5"');
  const cls = Object.fromEntries(KINDS.map(([k, , c]) => [k, c]));
  let d = { ink: '', mut: '', acc: '' };
  for (const sp of spans) { const y = LS(sp.size) + ((sp.id * 7) % 13 - 6) * 0.9; d[cls[sp.tag]] += `M${S.r(X(sp.t))} ${S.r(y)}H${S.r(X(sp.to))}`; }   // spread blocks of one size a little, so that lifetimes can be told apart
  for (const c of ['mut', 'ink', 'acc']) b += `<path d="${d[c]}" class="${c}" stroke-width="0.8" fill="none"/>`;
  // phases
  const phase = (t0, t1, s) => S.line(X(t0), y2 + h2 + 6, X(t1), y2 + h2 + 6, 'mut', 1) + S.text((X(t0) + X(t1)) / 2, y2 + h2 + 18, s, 'mut', 'middle', 'font-size="9.5"');
  const tags = tr.map((e) => e.tag || born.get(e.id).tag);
  const first = (tag) => tags.indexOf(tag), lastA = (tag) => tr.reduce((k, e, i) => (e.op === 'a' && e.tag === tag ? i : k), -1);
  const pl = tr.findIndex((e, i) => e.op === 'a' && e.tag === 'record' && i > lastA('node')), late = first('late'), peakAt = tr.findIndex((e, i) => i > late && e.tag === 'buffer' && e.op === 'a' && tr.slice(i, i + 3).every((x) => x.tag === 'buffer'));
  b += phase(0, pl, 'ramp') + phase(pl, late, 'plateau') + phase(late, peakAt, 'holes, new size') + phase(peakAt, N, 'peak');
  b += S.text(x0 + w / 2, y2 + h2 + 34, `operations (${N}: ${N / 2} allocations and ${N / 2} frees)`, 'mut', 'middle');
  KINDS.forEach(([k, s, c], i) => { const lx = 70 + (i % 2) * 300, ly = y2 + h2 + 52 + Math.floor(i / 2) * 15; b += S.line(lx, ly - 4, lx + 18, ly - 4, c, 1.6) + S.text(lx + 24, ly, s, '', 'start', 'font-size="9.5"'); });
  return S.svg(680, y2 + h2 + 76, b);
};
if (require.main === module) process.stdout.write(module.exports());
