// Walkthrough 16.1 — one migration of wc from alpha to beta at step 1,000 (policy transfer, memory changed), frame
// by frame from a real run of lib/net16.js: the process before, its image, the MIGRATE call, the rebuilt process,
// the first calls after the move, and the end of the run.
const S = require('../_svg.js');
const F = require('./_lib.js');
const N = require('book:lib/net16'), P = require('book:lib/programs-16'), D = require('book:lib/draw');
const AT = 1000;
module.exports = () => {
  const w = N.world(), src = P.wc(), names = D.funcLines(src).names;
  let p = w.alpha.spawn(src);
  while (p.machine.counters.steps < AT) p.machine.step();
  const before = { step: p.machine.counters.steps, locals: p.machine.frames[p.machine.frames.length - 1].locals.slice(), handles: p.rec.handles.map((h) => ({ ...h })), rt: w.net.counters.roundTrips, t: w.net.clock, out: w.alpha.con.text() };
  const fullCall = N.encodeImage({ pid: p.pid, home: p.home, policy: 'transfer', code: p.code, snap: p.machine.snapshot(), handles: p.rec.handles }, { memory: 'all' }).bytes.length + N.CALL_HEADER;
  const q = N.migrate(p, 'beta', 'transfer', { memory: 'changed' });
  const mg = w.net.log.find((e) => e.kind === 'migrate'), msgs = w.net.log.filter((e) => e.kind === 'msg' && e.proc === 'MIGRATE');
  const after = { step: q.machine.counters.steps, locals: q.machine.frames[q.machine.frames.length - 1].locals.slice(), handles: q.rec.handles.map((h) => ({ ...h })), rt: w.net.counters.roundTrips, t: w.net.clock };
  const i0 = w.net.log.length; let mid = null;
  while (q.machine.running) {
    q.machine.step();
    const reads = w.net.log.slice(i0).filter((e) => e.kind === 'sys' && e.name === 'read');
    if (!mid && reads.length) mid = { step: q.machine.counters.steps, locals: q.machine.frames[q.machine.frames.length - 1].locals.slice(), handles: q.rec.handles.map((h) => ({ ...h })), rt: w.net.counters.roundTrips, t: w.net.clock, out: w.alpha.con.text() };
  }
  const later = w.net.log.slice(i0).filter((e) => e.kind === 'sys');

  const end = { rt: w.net.counters.roundTrips, t: w.net.clock, out: w.alpha.con.text(), c: q.machine.counters };
  const A = { x: 12, w: 200 }, B = { x: 468, w: 200 }, H = 250;
  const frame = ({ on, state, image, msg, note, extra, out, rt, t, hot }) => {
    let b = '';
    for (const [X, name] of [[A, 'alpha'], [B, 'beta']]) { b += S.rect(X.x, 8, X.w, H - 16, 'f-fill'); b += S.text(X.x + 8, 24, `node ${name}`, 'b'); }
    b += S.text(A.x + 8, 40, `console: ${JSON.stringify(out)}`, 'mut', 'start', 'font-size="10"');
    b += S.text(B.x + 8, 40, 'stores /home/ada/log.txt', 'mut', 'start', 'font-size="10"');
    if (state) {
      const X = on === 'alpha' ? A : B, y = 52;
      b += S.rect(X.x + 8, y, X.w - 16, 182, 'f-paper');
      b += S.text(X.x + 16, y + 16, `process ${p.pid}: wc, step ${F.fmt(state.step)}`, 'b');
      b += S.text(X.x + 16, y + 32, 'locals', 'lbl mut');
      names.forEach((nm, i) => { b += S.text(X.x + 16 + (i % 3) * 62, y + 46 + Math.floor(i / 3) * 13, `${nm} ${state.locals[i]}`, '', 'start', 'font-size="10"'); });
      b += S.text(X.x + 16, y + 86, 'handle table', 'lbl mut');
      state.handles.forEach((h, i) => {
        const residual = h && h.kind === 'console' && h.node !== on, local = h && h.node === on;
        const s = !h ? `${i}  —` : h.kind === 'console' ? `${i}  console on ${h.node}` : `${i}  file on ${h.node}, ref ${h.ref}`;
        b += S.text(X.x + 16, y + 100 + i * 13, s + (residual ? '  (stays home)' : local && h.kind === 'file' && hot ? '  (now local)' : ''), hot && (residual || (local && h.kind === 'file')) ? 'acc' : '', 'start', 'font-size="10"');
      });
    }
    if (image) {
      const y = 60, x = 262; b += S.text(x, y, 'the image', 'lbl mut');
      let yy = y + 16; for (const [k, v] of Object.entries(image)) { b += S.text(x, yy, k, '', 'start', 'font-size="10"') + S.text(x + 150, yy, F.fmt(v), '', 'end', 'font-size="10"'); yy += 14; }
      b += S.line(x, yy - 9, x + 150, yy - 9, 'hair', 1) + S.text(x, yy + 4, 'total bytes', 'b', 'start', 'font-size="10"') + S.text(x + 150, yy + 4, F.fmt(Object.values(image).reduce((a, c) => a + c, 0)), 'b', 'end', 'font-size="10"');
    }
    if (msg) for (const [k, m] of msg.entries()) { const y0 = 96 + k * 40; const [x0, x1] = m.from === 'alpha' ? [A.x + A.w, B.x] : [B.x, A.x + A.w]; b += F.arrow(x0, y0, x1, y0 + 14, m.cls || 'ink', 1.4); b += S.text((A.x + A.w + B.x) / 2, y0 - 4, m.label, m.cls === 'acc' ? 'acc' : '', 'middle', 'font-size="10"'); }
    if (extra) extra.forEach((s, k) => { b += S.text(340, (msg ? 170 : 70) + k * 14, s, '', 'middle', 'font-size="10"'); });
    b += S.line(0, H, 680, H, 'hair', 1);
    b += S.text(12, H + 16, `round trips ${rt}`, 'b', 'start', S.mono) + S.text(150, H + 16, `link clock ${F.fmt(t)} µs`, 'b', 'start', S.mono);
    if (note) b += S.text(668, H + 16, note, 'mut', 'end');
    return S.svg(680, H + 26, b);
  };
  const sizes = { ...mg.sizes };
  const img = { header: sizes.header, code: sizes.code, memory: sizes.memory, registers: sizes.registers, 'kernel state': sizes.kernel };
  const call = msgs.find((m) => m.type === 'call'), rep = msgs.find((m) => m.type === 'reply');
  const firstPut = later.find((e) => e.name === 'putc'), firstRead = later.find((e) => e.name === 'read');
  return {
    title: 'Moving wc from alpha to beta',
    frames: [
      { svg: frame({ on: 'alpha', state: before, out: before.out, rt: before.rt, t: before.t, note: 'frozen between two instructions' }),
        caption: `\`wc\` has run ${F.fmt(before.step)} steps on \`alpha\`: it opened the log on \`beta\`, read two 32-byte chunks and wrote one dot, and is scanning the second chunk ($i = ${before.locals[2]}$). Handle 3 names the file by the node that stores it. The kernel stops stepping it: the process is frozen between two instructions.` },
      { svg: frame({ on: 'alpha', state: before, image: img, out: before.out, rt: before.rt, t: before.t, note: 'extract: memory changed only' }),
        caption: `The kernel extracts the image. The memory part holds only the ${sizes.memory - 8 - 8} bytes that differ from the program's initial memory, plus their offsets and lengths; the code is the module itself; the registers are the value stack and the one frame with its locals and open blocks; the kernel state is the handle table, ${sizes.kernel} bytes for four handles.` },
      { svg: frame({ msg: [{ from: 'alpha', label: `MIGRATE call: ${call.bytes} bytes`, cls: 'acc' }, { from: 'beta', label: `reply: ${rep.bytes} bytes, the new process id` }], out: before.out, rt: after.rt, t: after.t, note: 'transfer: one remote call' }),
        caption: `The image travels as the payload of one \`MIGRATE\` call of ${call.bytes} bytes, which takes ${F.fmt(call.t1 - call.t0)} µs on the link; with the reply, the round trip takes ${F.fmt(mg.t1 - mg.t)} µs. With all ${F.fmt(65536)} bytes of memory the call would be ${F.fmt(fullCall)} bytes. \`beta\`'s kernel replies once the process exists there.` },
      { svg: frame({ on: 'beta', state: after, out: before.out, rt: after.rt, t: after.t, hot: true, note: 'rebuilt on beta, same step' }),
        caption: `\`beta\` rebuilds the machine with \`Machine.restore\`, linked to its own system-call table. The step count, the locals and the handle table are the same. Handle 3 now names a file on the node the process runs on, so reads of it are local. Handles 0 to 2 still name \`alpha\`'s console, which cannot move with the process (§16.7).` },
      { svg: frame({ on: 'beta', state: mid, out: mid.out, rt: mid.rt, t: mid.t, hot: true, msg: [{ from: 'beta', label: `step ${F.fmt(firstPut.step)}: os.putc(46), a '.': CWRITE to alpha` }], extra: [`step ${F.fmt(firstRead.step)}: os.read(3, 256, 32) → ${firstRead.result}`, `local: ${firstRead.roundTrips} round trips`], note: 'the first calls after the move' }),
        caption: `At step ${F.fmt(firstPut.step)} \`wc\` finishes the chunk and writes a dot with \`os.putc(46)\` (46 is the code of \`.\`): the console is on \`alpha\`, so \`beta\`'s kernel sends it there in a \`CWRITE\` call, one round trip. At step ${F.fmt(firstRead.step)} it reads the next chunk, and the read costs no message at all.` },
      { svg: frame({ out: end.out, rt: end.rt, t: end.t, extra: ['wc has returned on beta;', 'its output is on alpha\'s console'], note: `done: ${F.fmt(end.c.steps)} steps, ${end.c.crossings} crossings` }),
        caption: `\`wc\` ends on \`beta\` after ${F.fmt(end.c.steps)} steps and ${end.c.crossings} crossings, as it would have on \`alpha\`, and its output is on \`alpha\`'s console. The run made ${end.rt} round trips in all: 3 before the move, 1 for it, and ${end.rt - after.rt} after it, every one of them console output.` },
    ],
  };
};
if (require.main === module) console.log(JSON.stringify(module.exports().frames.map((f) => f.caption), null, 1));
