// Figure 6.1 — cooperative against preemptive: spin and a job A on OS-3, once with one unlimited slice (the kernel
// waits for the process to give the processor back) and once with 50-step slices taken back by the machine's fuel.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs'), Q = require('book:lib/programs-06');
const { OS3 } = require('book:lib/os3');
const T = 1000;
function run(quantum) {
  const k = new OS3({ policy: 'rr', quantum });
  k.spawn('spin', wat(P.spin)); k.spawn('A', wat(Q.job('A', 40)));
  return k.run(T);
}
module.exports = () => {
  const runs = [{ r: run(1e9), title: 'one slice of unlimited length: the kernel waits for the process' }, { r: run(50), title: 'slices of 50 steps: the fuel runs out and the kernel takes the processor back' }];
  const x0 = 64, w = 596, X = (t) => x0 + (Math.min(t, T) / T) * w;
  let b = '', y = 20;
  for (const { r, title } of runs) {
    b += S.text(16, y, title, 'lbl mut');
    const rows = [{ pid: 1, name: 'spin' }, { pid: 2, name: 'A' }];
    rows.forEach((row, j) => {
      const yy = y + 12 + j * 24;
      b += S.text(16, yy + 13, row.name, 'b');
      b += S.line(x0, yy + 9, x0 + w, yy + 9, 'hair', 1);
      for (const s of r.slices.filter((s) => s.pid === row.pid)) {
        b += S.rect(X(s.start), yy + 1, Math.max(1, X(s.end) - X(s.start)), 16, row.pid === 1 ? 'f-fill2' : 'f-ink', 'stroke="currentColor" stroke-width="0.4"');
        if (s.why === 'quantum') b += S.line(X(s.end), yy - 2, X(s.end), yy + 20, 'acc', 1.2);
      }
    });
    const A = r.procs[1];
    const note = A.finish === null ? `A never runs: ${A.run} steps in ${T}` : `A finishes at step ${A.finish}; each red mark is a preemption`;
    b += S.text(x0, y + 74, note, A.finish === null ? 'acc' : 'mut');
    y += 100;
  }
  for (const t of [0, 250, 500, 750, 1000]) b += S.line(X(t), y - 18, X(t), y - 12, 'mut', 1) + S.text(X(t), y, t, 'mut', t === 0 ? 'start' : t === T ? 'end' : 'middle');
  b += S.text(x0 + w / 2, y + 16, 'time, in steps', 'mut', 'middle');
  return S.svg(680, y + 26, b);
};
module.exports.runs = () => [run(1e9), run(50)];
if (require.main === module) process.stdout.write(module.exports());
