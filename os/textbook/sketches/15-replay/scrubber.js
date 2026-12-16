// scrubber.js — time-travel debugging on a recorded run. setup records the program once (lib/replay15.js record) and
// builds a tape with a checkpoint every `every` steps. Each frame seeks to the chosen step: it restores the last
// checkpoint at or before it and replays forward from the log, and it shows what that cost.
const D = require('book:lib/draw');
const { wat } = require('book:lib/wat');
const R = require('book:lib/replay15');
const P15 = require('book:lib/programs-15'), P0 = require('book:lib/programs');
const C = D.C;
const PROGRAMS = { upper: { src: P0.upper, input: 'Hi, os-0! Replay me.' }, race: { src: P15.race(40), input: '' }, echo: { src: P15.echo, input: 'echo me' } };

exports.meta = {
  title: 'Replay scrubber',
  chapter: '15',
  about: 'A recorded run, replayed to any step: forwards, backwards, or straight to a step, from the nearest checkpoint.',
  size: [640, 420],
  params: {
    program: { value: 'upper', options: ['upper', 'race', 'echo'] },
    every: { value: 100, options: [0, 50, 100, 250, 500, 1000], label: 'checkpoint every (steps; 0: none)' },
    step: { value: -1, min: -1, max: 4200, step: 1, label: 'step (−1 plays)' },
    rate: { value: 30, min: 1, max: 200, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  const p = PROGRAMS[params.program], bytes = wat(p.src), host = R.consoleClock({ input: p.input });
  const { log } = R.record(bytes, host.imports);
  const tape = new R.Tape(bytes, log, { every: +params.every });
  return { src: p.src, listing: D.funcLines(p.src).lines, log, tape, output: host.con.text(), input: p.input };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, T = S.tape;
  const k = D.stepAt(env, T.end, env.params.rate);
  const { machine: m, cursor, from, cost } = T.seek(k);
  D.clear(ctx, w, h);
  D.text(ctx, `replay of ${env.params.program} · step ${k} of ${T.end}`, 12, 20, { bold: true, size: 13 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // listing of the function the machine is in
  const fr = m.frames[m.frames.length - 1], inStart = fr && fr.f.index === m.exportIndex('_start');
  const L = inStart || !fr ? S.listing : null;
  D.label(ctx, fr ? (inStart ? 'guest: _start' : `guest: function ${fr.f.index}`) : 'guest: returned', 12, 48);
  if (L) {
    const lh = 13.2, rows = 15, pc = fr ? fr.pc : -1, first = Math.max(0, Math.min(L.length - rows, pc - 8));
    for (let i = first; i < Math.min(L.length, first + rows); i++) {
      const y = 64 + (i - first) * lh;
      if (i === pc) D.box(ctx, 8, y - 10, 250, lh, C.sel, null);
      D.text(ctx, String(i).padStart(2, ' '), 12, y, { mono: true, size: 10, color: C.mut });
      D.text(ctx, L[i], 34, y, { mono: true, size: 10, color: i === pc ? C.acc : C.ink });
    }
  } else D.text(ctx, `next instruction ${fr.pc} of ${fr.f.code.length}`, 12, 66, { mono: true });
  // state
  const sx = 280;
  D.label(ctx, 'operand stack', sx, 48);
  const st = m.stack.slice(-5).reverse();
  if (!st.length) D.text(ctx, 'empty', sx, 66, { color: C.mut });
  st.forEach((v, i) => { D.box(ctx, sx, 54 + i * 20, 90, 18, C.fill2, null); D.text(ctx, String(v), sx + 6, 67 + i * 20, { mono: true }); });
  D.label(ctx, 'locals', sx, 168);
  (fr ? fr.locals : []).slice(0, 4).forEach((v, i) => D.text(ctx, `${i}: ${v}`, sx, 186 + i * 15, { mono: true }));
  // the log around the cursor
  const lx = 400;
  D.label(ctx, `replay log · ${S.log.entries.length} entries`, lx, 48);
  const lo = Math.max(0, Math.min(S.log.entries.length - 9, cursor - 4));
  for (let j = lo; j < Math.min(S.log.entries.length, lo + 9); j++) {
    const e = S.log.entries[j], y = 66 + (j - lo) * 15, name = S.log.names[e.i].split('.')[1];
    const txt = `${String(j).padStart(3, ' ')} ${name}${e.r !== undefined ? ` → ${e.r}` : `(${e.args.join(',')})`}${e.w ? ` +${e.w.reduce((n, x) => n + x[1].length, 0)}B` : ''}`;
    D.text(ctx, txt, lx, y, { mono: true, size: 10, color: j === cursor ? C.acc : j < cursor ? C.mut : C.ink });
    if (j === cursor) D.text(ctx, '▸', lx - 4, y, { color: C.acc, align: 'right' });
  }
  // output computed so far: putc entries consumed
  D.label(ctx, 'output so far', lx, 214);
  const out = String.fromCharCode(...S.log.entries.slice(0, cursor).filter((e) => S.log.names[e.i] === 'os.putc').map((e) => e.args[0] & 255));
  D.box(ctx, lx, 220, w - lx - 12, 22, C.fill, C.hair);
  D.text(ctx, JSON.stringify(out).slice(1, -1).slice(-30), lx + 6, 235, { mono: true });
  // timeline: checkpoints and the seek
  const ty = 300, X0 = 12, W = w - 24, X = (s) => X0 + (s / Math.max(T.end, 1)) * W;
  D.label(ctx, `the run: ${T.checkpoints.length} checkpoint${T.checkpoints.length === 1 ? '' : 's'}, ${T.bytesStored.toLocaleString('en-US')} bytes of memory kept`, 12, ty - 18);
  D.rule(ctx, X0, ty, X0 + W, ty, C.hair);
  for (const c of T.checkpoints) { ctx.fillStyle = C.ink; ctx.fillRect(X(c.step) - 1, ty - 7, 2, 14); }
  ctx.fillStyle = C.sel; ctx.fillRect(X(from), ty - 5, Math.max(2, X(k) - X(from)), 10);
  ctx.fillStyle = C.acc; ctx.fillRect(X(k) - 1, ty - 10, 2, 20);
  D.text(ctx, `this frame: restored the checkpoint at step ${from} (${cost.bytes.toLocaleString('en-US')} bytes), replayed ${cost.steps} steps`, 12, ty + 26, { color: cost.steps > 500 ? C.acc : C.ink });
  D.text(ctx, `step back: seek(${Math.max(0, k - 1)}) replays ${Math.max(0, k - 1) - T.checkpoints.filter((c) => c.step <= Math.max(0, k - 1)).pop().step} steps`, 12, ty + 44, { color: C.mut });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `steps ${m.counters.steps}`, 12, h - 16, { mono: true, bold: true });
  D.text(ctx, `crossings ${m.counters.crossings}`, 120, h - 16, { mono: true, bold: true });
  D.text(ctx, `log: ${R.logSize(S.log)} bytes for ${T.end} steps`, w - 12, h - 16, { align: 'right', color: C.mut });
};
