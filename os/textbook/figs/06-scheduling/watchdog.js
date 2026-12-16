// Figure 6.6 — the watchdog catches a starving policy. OS-3 loads the priority module; H never ends and has the
// highest weight, so the policy chooses it at every decision and A and C never run. When A has waited longer than
// the timeout, the watchdog unloads the module and the kernel falls back to round-robin (lib/sched-06.js, hogged).
const S = require('../_svg.js');
const X6 = require('book:lib/sched-06');
module.exports = () => {
  const r = X6.hogged(), T = r.now, timeout = 1000, un = r.events.find((e) => e.kind === 'unload');
  const x0 = 70, w = 590, X = (t) => x0 + (t / T) * w;
  let b = S.text(16, 12, 'which process runs, and the steps the policy spends choosing', 'lbl mut');
  const rows = [{ name: 'policy', pid: -1 }, ...r.procs.map((p) => ({ name: `${p.name}  w${p.weight}`, pid: p.pid }))];
  rows.forEach((row, j) => {
    const y = 36 + j * 20;
    b += S.text(16, y + 11, row.name, row.pid < 0 ? 'mut' : 'b', 'start', 'font-size="10"');
    b += S.line(x0, y + 7, x0 + w, y + 7, 'hair', 1);
    if (row.pid < 0) for (const d of r.decisions) { if (d.steps) b += S.rect(X(d.t - d.steps), y + 1, Math.max(0.8, X(d.t) - X(d.t - d.steps)), 12, 'f-mut', 'stroke="none"'); }
    else for (const s of r.slices.filter((s) => s.pid === row.pid)) b += S.rect(X(s.start), y + 1, Math.max(0.8, X(s.end) - X(s.start)), 12, row.name.startsWith('H') ? 'f-fill2' : 'f-ink', 'stroke="currentColor" stroke-width="0.3"');
  });
  // the longest wait in the run queue at every decision, against the timeout
  const gy = 140, gh = 80, YM = 1200, Y = (v) => gy + gh - (Math.min(v, YM) / YM) * gh;
  b += S.text(16, gy - 6, 'longest wait', 'lbl mut');
  b += S.line(x0, Y(timeout), x0 + w, Y(timeout), 'mut dash', 1) + S.text(x0 + w, Y(timeout) - 4, `timeout ${timeout}`, 'mut', 'end', 'font-size="9.5"');
  b += S.line(x0, Y(0), x0 + w, Y(0), 'hair', 1);
  // the longest wait in the run queue at every decision (each decision records it), as a step function
  const pts = [`${S.r(X(0))},${S.r(Y(0))}`];
  for (const d of r.decisions) pts.push(`${S.r(X(d.t))},${S.r(Y(d.wait))}`);
  b += `<polyline points="${pts.join(' ')}" fill="none" class="ink" stroke-width="1.2"/>`;
  // the unload
  b += S.line(X(un.t), 22, X(un.t), gy + gh, 'acc', 1.6);
  b += S.text(X(un.t) + 8, gy + 40, `step ${un.t}: ${un.reason}`, 'acc', 'start', 'font-size="9.5"');
  b += S.text(X(un.t) + 8, gy + 54, 'the watchdog unloads the module; round-robin takes over', 'acc', 'start', 'font-size="9.5"');
  b += S.text(X(un.t / 2), 30, 'priority module', 'mut', 'middle', 'font-size="9.5"') + S.text(X((un.t + T) / 2), 30, 'round-robin (built in)', 'mut', 'middle', 'font-size="9.5"');
  for (const t of [0, 1000, 2000, 3000, T]) b += S.text(X(t), gy + gh + 16, t, 'mut', t === 0 ? 'start' : t === T ? 'end' : 'middle', 'font-size="9.5"');
  b += S.text(x0 + w / 2, gy + gh + 30, 'time, in steps', 'mut', 'middle');
  return S.svg(680, gy + gh + 38, b);
};
if (require.main === module) process.stdout.write(module.exports());
