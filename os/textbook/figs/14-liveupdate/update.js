// Walkthrough 14.1 — one update in OS-8, frame by frame: the kernel is run to each tick of the quiescent run
// (lib/liveupdate14.js, meterKernel) and its tables are drawn as they are at that tick: before the tick's step, after
// the kernel's own work for the tick (the chapter's convention, §14.1).
const S = require('../_svg.js');
const { meterKernel } = require('book:lib/liveupdate14');
const LAYOUT = { 1: ['count', 'total'], 2: ['count', 'peak', 'total'] };
function at(tick) { const k = meterKernel({}); k.runUntil(tick); k.housekeeping(); return k; }
function frame(k, hot) {
  const svc = k.services.get('meter'), u = k.updates[0];
  let b = S.text(16, 16, `tick ${k.tick}`, 'b');
  // clients
  b += S.text(16, 40, 'clients', 'lbl mut');
  k.procs.filter((p) => p.kind === 'client').forEach((p, i) => {
    const y = 58 + i * 50, last = [...k.calls].reverse().find((c) => c.from === p.name && c.status !== 'queued' && c.status !== 'running');
    const state = p.status === 'waiting' ? `starts at tick ${p.at}` : p.status === 'link error' ? p.error : p.waiting ? `waits for call ${p.waiting.id}: ${p.waiting.fn}(${p.waiting.args})` : p.status;
    b += S.text(16, y, `${p.name}  ${p.binds ? p.binds.join(' ') : ''}`, 'b', 'start', S.mono) + S.text(16, y + 14, state, hot === p.name ? 'acc' : '');
    if (last) b += S.text(16, y + 28, `last reply: call ${last.id} → ${last.reply}`, 'mut');
  });
  // kernel
  const kx = 236;
  b += S.line(kx - 12, 30, kx - 12, 224, 'hair', 1);
  b += S.text(kx, 40, 'kernel', 'lbl mut');
  b += S.text(kx, 58, 'interface table', 'mut');
  [...k.providers.entries()].forEach(([i, s], j) => { b += S.text(kx, 74 + j * 14, `${i} → ${s}`, hot === 'table' && i === 'meter@2' ? 'acc' : '', 'start', S.mono); });
  b += S.text(kx, 118, `queue${svc.held ? ' (held)' : ''}`, svc.held ? 'acc' : 'mut');
  b += S.text(kx, 134, svc.queue.length ? svc.queue.map((c) => `call ${c.id} ${c.from}.${c.fn}(${c.args})`).join(', ') : 'empty', hot === 'queue' ? 'acc' : '', 'start', S.mono);
  b += S.text(kx, 158, 'update to version 2', 'mut');
  b += S.text(kx, 174, u.state === 'draining' ? `due at ${u.requested}: waiting for quiescence` : u.state === 'swapped' ? `swapped at ${u.swapped}, ${u.copied} bytes copied` : `scheduled for tick ${u.at}`, u.state === 'draining' ? 'acc' : '');
  // service
  const sx = 476;
  b += S.line(sx - 12, 30, sx - 12, 224, 'hair', 1);
  b += S.text(sx, 40, 'service', 'lbl mut');
  b += S.text(sx, 58, `meter · version ${svc.version}`, 'b');
  const c = svc.current, fr = svc.machine.frames[0];
  b += S.text(sx, 74, c ? `inside: call ${c.id} ${c.fn}(${c.args})` : 'no call inside: quiescent', c ? '' : hot === 'svc' ? 'acc' : 'mut');
  if (c && fr) b += S.text(sx, 88, `next instruction ${fr.pc}`, 'mut');
  const v = svc.machine.view();
  LAYOUT[svc.version].forEach((n, i) => { const y = 104 + i * 22; b += S.rect(sx, y, 56, 18, 'f-fill2') + S.text(sx + 28, y + 13, v.getInt32(4 * i, true), '', 'middle', S.mono) + S.text(sx + 64, y + 13, `${n} @${4 * i}`, hot === 'svc' ? 'acc' : 'mut'); });
  return S.svg(680, 232, b);
}
module.exports = () => {
  const ticks = [190, 198, 201, 205, 300];
  const ks = ticks.map(at);
  const u = ks[2].updates[0], c8 = ks[4].calls.find((c) => c.id === 8);
  return {
    title: 'One update in OS-8: hold, drain, transfer, rebind',
    frames: [
      { svg: frame(ks[0], 'table'), caption: `Tick 190: the update falls due. The kernel first checks the new version against the interfaces the old one provides: version 2 exports \`add\`, \`total\` and \`count\` with their types, so it still provides \`meter@1\`. Then it holds the service. Call 7, A's \`add(2)\`, is inside: it has stored the count and not yet the total.` },
      { svg: frame(ks[1], 'queue'), caption: `Tick 198: during tick 197, B called \`add(2)\`. The call is queued like any other, but the service is held, so the kernel does not start it. B is suspended, waiting for a reply. Call 7 keeps running in version 1.` },
      { svg: frame(ks[2], 'svc'), caption: `Tick 201: call 7 has returned 7 to A, and the service is quiescent. The kernel snapshots version 1, creates an instance of version 2, and runs \`meter1to2\` over the snapshot: ${u.copied} bytes copied, the count kept at 0, the total moved to 8, the peak set to 0. It rebinds the interface names and releases the hold.` },
      { svg: frame(ks[3], 'svc'), caption: `Tick 205: from tick ${c8.started} the held call 8 runs, in version 2. B never sees the update; it gets its reply, ${c8.reply}, the eighth sample, at tick ${c8.replied}, from code that did not exist when it made the call.` },
      { svg: frame(ks[4], 'table'), caption: `Tick 300: client C starts. It imports \`meter@2\`, which only version 2 provides, so it could not have been started before the update. It links now, and the kernel routes its calls to the same instance that serves A and B.` },
    ],
  };
};
