// Figure 8.3 — the shared ring over one run: 64 lines of 16 bytes through a 256-byte ring. Top: bytes in the ring
// (tail − head, read from the shared page after every step). Bottom: which process runs, and each IPC crossing.
const S = require('../_svg.js');
const P = require('book:lib/programs-08');
module.exports = () => {
  const pts = [], runs = [], ipcs = [];
  let lastIpc = 0, lastRunner = null, step = 0;
  P.boot('lines', { mode: 'ring', n: 64, len: 16, probe: (p, k) => {
    step++;
    const c = k.procs.find((q) => q.name === 'client'), dv = new DataView(c.m.memory.buffer, c.m.memory.byteOffset);
    const head = dv.getInt32(65536, true), tail = dv.getInt32(65536 + 4, true);
    if (!pts.length || pts[pts.length - 1][1] !== tail - head || step % 200 === 0) pts.push([step, tail - head]);
    if (p.name !== lastRunner) { runs.push([step, p.name]); lastRunner = p.name; }
    if (k.counters.ipc !== lastIpc) { ipcs.push([step, p.name]); lastIpc = k.counters.ipc; }
  } }).run();
  const total = step, x0 = 60, w = 590, X = (s) => x0 + (s / total) * w;
  const y0 = 30, h = 150, Y = (v) => y0 + h - (v / 256) * h;
  let b = S.text(x0 - 44, 18, 'bytes in the ring', 'lbl mut');
  for (const v of [0, 128, 256]) b += S.line(x0, Y(v), x0 + w, Y(v), 'hair', 1) + S.text(x0 - 6, Y(v) + 4, v, 'mut', 'end');
  let d = `M${S.r(X(pts[0][0]))},${S.r(Y(pts[0][1]))}`; let prev = pts[0][1];
  for (const [s, v] of pts.slice(1)) { d += ` L${S.r(X(s))},${S.r(Y(prev))} L${S.r(X(s))},${S.r(Y(v))}`; prev = v; }
  d += ` L${S.r(X(total))},${S.r(Y(prev))}`;
  b += S.path(d, 'ink', 1.2);
  // who runs
  const ry = y0 + h + 30;
  b += S.text(x0 - 6, ry + 10, 'client', 'mut', 'end') + S.text(x0 - 6, ry + 30, 'console', 'mut', 'end');
  runs.forEach(([s, name], i) => { const e = i + 1 < runs.length ? runs[i + 1][0] : total; b += S.rect(X(s), name === 'client' ? ry : ry + 20, Math.max(0.6, X(e) - X(s)), 14, name === 'client' ? 'f-fill2' : 'f-fill', 'stroke="none"'); });
  for (const [s, name] of ipcs) b += S.line(X(s), name === 'client' ? ry - 2 : ry + 18, X(s), name === 'client' ? ry + 16 : ry + 36, 'acc', 1.4);
  for (const s of [0, 10000, 20000, 30000]) if (s < total) b += S.text(X(s), ry + 54, s.toLocaleString('en-US'), 'mut', 'middle');
  b += S.text(x0 + w, ry + 54, `${total.toLocaleString('en-US')} steps`, 'mut', 'end');
  b += S.text(x0, ry + 72, `${ipcs.length} IPC crossings (red ticks), ${runs.length - 1} context switches, 0 bytes copied by the kernel`, 'mut');
  return S.svg(680, ry + 80, b);
};
if (require.main === module) process.stdout.write(module.exports());
