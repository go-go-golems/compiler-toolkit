// Figure 8.4 — the message sequence of cat on OS-4, drawn from the kernel's event log of one real run.
// Lanes: the client, the kernel, the file server, the console server. A wide bar is the process running, a thin line
// a process ready to run, a dashed line a process blocked in the kernel. Each message is an arrow through the kernel,
// labelled with its type and its length; the margin gives the global step count at each event.
const S = require('../_svg.js');
const P = require('book:lib/programs-08');
module.exports = () => {
  const r = P.boot('cat', { trace: true }).run();
  const names = r.procs.map((p) => p.name);               // console, files, client (spawn order)
  const lanes = { client: 110, kernel: 300, files: 470, console: 610 };
  const rows = r.log.filter((e) => ['block', 'deliver', 'reply', 'exit'].includes(e.kind));
  const top = 62, dy = 30, H = top + rows.length * dy + 30;
  let b = '';
  b += S.text(16, 20, 'step', 'lbl mut');
  for (const [n, x] of Object.entries(lanes)) b += S.text(x, 20, n === 'kernel' ? 'kernel (OS-4)' : n === 'client' ? 'client: cat' : n + ' server', 'b', 'middle');
  b += S.text(lanes.kernel, 34, 'lifts, checks, lowers', 'mut', 'middle');
  b += S.line(lanes.kernel, 42, lanes.kernel, H - 26, 'mut', 1);
  const y0 = 44, yEnd = H - 26;
  for (const [pi, name] of names.entries()) {
    const x = lanes[name];
    for (let i = -1; i < rows.length; i++) {
      const ya = i < 0 ? y0 : top + i * dy, yb = i + 1 < rows.length ? top + (i + 1) * dy : yEnd;
      const runner = i + 1 < rows.length ? rows[i + 1].cur : null;
      const st = runner === name ? 'running' : i < 0 ? 'ready' : rows[i].states[pi];
      if (st === 'running') b += S.rect(x - 4, ya, 8, yb - ya, 'f-fill2', 'stroke="currentColor" stroke-width="0.8"');
      else if (st === 'ready') b += S.line(x, ya, x, yb, 'ink', 1);
      else if (st === 'blocked') b += S.line(x, ya, x, yb, 'mut dash', 1);
    }
  }
  rows.forEach((e, i) => {
    const y = top + i * dy;
    b += S.text(16, y + 4, e.steps, 'mut', 'start', S.mono);
    if (e.kind === 'deliver' || e.kind === 'reply') {
      const a = lanes[e.proc], z = lanes[e.to], dir = Math.sign(z - a), red = e.kind === 'deliver' && e.to === 'files';
      b += S.arrow(a + dir * 6, y, z - dir * 6, y, red ? 'acc' : 'ink', 1.4);
      b += `<circle cx="${lanes.kernel}" cy="${y}" r="3.2" class="${red ? 'f-acc' : 'f-ink'}"/>`;
      const label = `${e.desc}: ${e.len} B`;
      const lx = (lanes.client + lanes.kernel) / 2;           // every message here starts or ends at the client
      b += S.text(lx, y - 6, label, red ? 'acc' : '', 'middle');
    } else if (e.kind === 'block') b += S.text(lanes[e.proc] + (e.proc === 'console' ? -10 : 10), y + 4, 'blocks in recv', 'mut', e.proc === 'console' ? 'end' : 'start');
    else if (e.kind === 'exit') b += S.text(lanes[e.proc] + 10, y + 4, 'returns from _start', 'mut');
  });
  b += S.text(16, H - 6, `${r.counters.messages} messages, ${r.counters.bytes} bytes copied, ${r.counters.switches} context switches, ${r.counters.crossings} crossings, ${r.counters.steps} steps in all`, 'mut');
  return S.svg(680, H, b);
};
if (require.main === module) process.stdout.write(module.exports());
