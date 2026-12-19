// Figure 14.3 — what is in flight when an update arrives at tick 190 without quiescence: the snapshot's frame in
// version 1's add, the memory in version 1's layout and converted by meter1to2, and what the frame does if it is
// resumed in version 2's add over the converted memory. All computed: the snapshot is the one OS-8 took
// (lib/liveupdate14.js), and the resumed frame is run on the teaching machine.
const S = require('../_svg.js');
const D = require('book:lib/draw');
const { Machine, decode } = require('book:lib/machine');
const { runMeter, BYTES } = require('book:lib/liveupdate14');
const P = require('book:lib/programs-14');
const { transferState } = require('book:lib/os8');

function inflight() {
  const k = runMeter({ quiesce: false }), u = k.updates[0], snap = u.snapshot;
  const words = (mem) => { const v = new DataView(Uint8Array.from(mem.slice(0, 12)).buffer); return [0, 4, 8].map((a) => v.getInt32(a, true)); };
  // resume the frame in version 2, with version 2's memory as meter1to2 makes it
  const mod2 = decode(BYTES.meter2), fresh = new Machine(mod2, {});
  transferState(P.meter1to2, snap, fresh);
  const moved = Machine.restore(mod2, {}, { ...snap, memory: Array.from(fresh.memory), status: 'running' });
  const before = words(Array.from(fresh.memory)); moved.run(100);
  return { snap, at: u.requested, oldWords: words(snap.memory), v2Before: before, v2After: words(Array.from(moved.memory)), result: moved.result, frame: snap.frames[0] };
}

module.exports = () => {
  const r = inflight(), fr = r.frame, pc = fr.pc;
  const L1 = D.funcLines(P.meter1, 'add').lines, L2 = D.funcLines(P.meter2, 'add').lines;
  let b = '';
  const listing = (x, title, lines, hot, cls) => {
    let s = S.text(x, 16, title, 'lbl mut');
    lines.forEach((t, i) => {
      const y = 32 + i * 12.4;
      if (i === hot) s += S.rect(x - 2, y - 9.5, 150, 12.4, 'f-sel', 'stroke-width="0"');
      s += S.text(x, y, String(i).padStart(2, ' '), 'mut', 'start', S.mono + ' font-size="9.5"') + S.text(x + 20, y, t, i === hot ? cls : '', 'start', S.mono + ' font-size="9.5"');
    });
    return s;
  };
  b += listing(16, 'version 1: add', L1, pc, 'b');
  b += S.text(170, 32 + pc * 12.4, '◂ next', 'b', 'start', 'font-size="9.5"');
  // the frame
  const fx = 214;
  b += S.text(fx, 16, `the snapshot at tick ${r.at}`, 'lbl mut');
  b += S.text(fx, 34, `frame: add, next instruction ${pc}, local $x = ${fr.locals[0]}`, '', 'start', 'font-size="10.5"');
  b += S.text(fx, 54, 'operand stack, top first', 'mut');
  const roles = ['load address (from 7)', 'store address (from 6)'];
  r.snap.stack.slice().reverse().forEach((v, i) => { b += S.rect(fx, 60 + i * 20, 44, 18, 'f-fill2') + S.text(fx + 22, 73 + i * 20, v, '', 'middle', S.mono) + S.text(fx + 52, 73 + i * 20, roles[i], 'mut'); });
  const words = (y, title, cells, cls) => {
    let t = S.text(fx, y, title, 'mut');
    cells.forEach(([n, a, v, note], i) => { const yy = y + 6 + i * 20; t += S.rect(fx, yy, 44, 18, cls) + S.text(fx + 22, yy + 13, v, '', 'middle', S.mono) + S.text(fx + 52, yy + 13, `${n} @${a}${note ? ': ' + note : ''}`, note && i === 0 ? '' : 'mut'); });
    return t;
  };
  b += words(118, 'memory, version 1 layout', [['count', 0, r.oldWords[0], `stored: ${r.oldWords[0] - 1} → ${r.oldWords[0]}`], ['total', 4, r.oldWords[1], `not yet + ${fr.locals[0]}`]], 'f-fill');
  b += words(176, 'converted by meter1to2 (§14.4)', [['count', 0, r.v2Before[0]], ['peak', 4, r.v2Before[1]], ['total', 8, r.v2Before[2]]], 'f-fill');
  b += S.text(fx, 256, 'resumed in version 2, instructions 8–11', 'mut');
  b += S.text(fx, 271, `load address 4 (the peak), add ${fr.locals[0]}, store at 4:`, 'acc');
  b += S.text(fx, 286, `peak ${r.v2Before[1]} → ${r.v2After[1]}; total stays ${r.v2After[2]}; add returns ${r.result}`, 'acc');
  // version 2's listing, pc marked in red
  b += listing(456, 'version 2: add', L2, pc, 'acc');
  b += S.text(610, 32 + pc * 12.4, '◂ same pc', 'acc', 'start', 'font-size="9.5"');
  for (const i of [8, 9, 10, 11]) b += S.rect(449, 32 + i * 12.4 - 9.5, 2, 12.4, 'f-acc', 'stroke-width="0"');
  b += S.arrow(fx + 166, 70, 444, 32 + pc * 12.4 - 3, 'acc', 1);
  return S.svg(680, 32 + L2.length * 12.4 + 8, b);
};
module.exports.inflight = inflight;
