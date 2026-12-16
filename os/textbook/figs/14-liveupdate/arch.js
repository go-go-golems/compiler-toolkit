// Figure 14.1 — how a client calls a service in OS-8, drawn from the kernel's tables at tick 20 of the workload
// (lib/liveupdate14.js, no update): one call inside the meter, another waiting in the kernel's queue.
const S = require('../_svg.js');
const { meterKernel } = require('book:lib/liveupdate14');
function at(tick) { const k = meterKernel({ update: false }); k.runUntil(tick); k.housekeeping(); return k; }
module.exports = () => {
  const k = at(20), svc = k.services.get('meter'), cur = svc.current, fr = svc.machine.frames[0];
  const clients = k.procs.filter((p) => p.kind === 'client' && p.status !== 'waiting' && p.status !== 'link error');
  let b = S.text(16, 16, `clients (guests), at tick ${k.tick}`, 'lbl mut');
  const cx = (i) => 120 + i * 270;
  clients.forEach((p, i) => {
    const w = p.waiting, queued = w && svc.queue.includes(w);
    b += S.rect(cx(i), 28, 230, 48, 'f-paper') + S.text(cx(i) + 115, 46, `client ${p.name} · imports ${p.binds.join(', ')}`, 'b', 'middle');
    b += S.text(cx(i) + 115, 64, w ? `suspended in call ${w.id}: ${w.fn}(${w.args})${queued ? ', queued' : ''}` : p.status, queued ? 'acc' : 'mut', 'middle');
    b += S.arrow(cx(i) + 80, 76, cx(i) + 80, 128, queued ? 'acc' : 'ink', 1.2) + S.text(cx(i) + 88, 106, '1', queued ? 'acc b' : 'b');
    if (!queued) b += S.arrow(cx(i) + 150, 128, cx(i) + 150, 76, 'ink', 1) + S.text(cx(i) + 158, 106, '4', 'b');
  });
  b += S.text(16, 122, 'kernel (host)', 'lbl mut');
  b += S.rect(120, 130, 500, 66, 'f-fill2');
  b += S.text(136, 150, 'interface table', 'b');
  [...k.providers.entries()].forEach(([i, s], j) => { b += S.text(136, 168 + j * 15, `${i}  →  ${s}`, '', 'start', S.mono); });
  b += S.text(330, 150, `queue of ${svc.name}`, 'b');
  b += S.text(330, 168, svc.queue.length ? svc.queue.map((c) => `call ${c.id} ${c.from}.${c.fn}(${c.args})`).join(', ') : 'empty', svc.queue.length ? 'acc' : '', 'start', S.mono);
  b += S.text(330, 184, 'started when the meter is free', 'mut');
  b += S.arrow(300, 196, 300, 240, 'ink', 1.2) + S.text(308, 222, '2', 'b');
  b += S.arrow(560, 240, 560, 196, 'ink', 1) + S.text(568, 222, '3', 'b');
  b += S.text(16, 236, 'service (guest)', 'lbl mut');
  b += S.rect(120, 242, 500, 46, 'f-paper');
  b += S.text(136, 262, `${svc.name} · version ${svc.version} · a module of exports, no _start`, 'b');
  b += S.text(136, 278, cur ? `inside: call ${cur.id} ${cur.from}.${cur.fn}(${cur.args}), next instruction ${fr.pc}` : 'no call inside', '', 'start');
  const legend = ['1  the import queues the call and suspends the client', '2  the kernel calls the export: one crossing', '3  the export returns its result to the kernel', '4  the kernel resumes the client with the result'];
  legend.forEach((t, i) => { b += S.text(120 + (i % 2) * 284, 310 + Math.floor(i / 2) * 15, t, 'mut'); });
  return S.svg(680, 336, b);
};
module.exports.at = at;
