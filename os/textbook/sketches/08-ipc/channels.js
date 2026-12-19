// channels.js — the same n lines sent to the console three ways on OS-4: a synchronous call per line, a queued
// post per line, or a ring in a shared page. The top shows the channel as the run goes: nothing buffered (call),
// the kernel's queue (post), or the 256 bytes of the ring with its head and tail. The bottom compares the three
// runs' final costs, with the chosen one's progress filled in.
const P = require('book:lib/programs-08');
const D = require('book:lib/draw');
const C = D.C;
const MODES = ['call', 'post', 'ring'];

exports.meta = {
  title: 'Copying channel or shared ring',
  chapter: '8',
  about: 'Send n lines to the console server by synchronous calls, by queued messages or through a shared ring, and compare crossings, bytes copied, context switches and steps.',
  size: [640, 420],
  params: {
    mode: { value: 'ring', options: MODES },
    lines: { value: 32, min: 1, max: 64, step: 1, label: 'lines' },
    len: { value: 16, min: 2, max: 128, step: 2, label: 'bytes per line' },
    queue: { value: 8, min: 1, max: 16, step: 1, label: 'queue length (post)' },
    step: { value: -1, min: -1, max: 120, step: 1, label: 'frame (−1 plays)' },
    rate: { value: 12, min: 1, max: 30, step: 1, label: 'frames per second' },
  },
};

const FRAMES = 120;
exports.setup = ({ params }) => {
  const { mode, lines: n, len, queue } = params;
  const finals = {};
  for (const m of MODES) finals[m] = P.boot('lines', { mode: m, n, len, queue }).run().counters;
  const total = finals[mode].steps, frames = [];
  let step = 0, ring = null;
  P.boot('lines', { mode, n, len, queue, probe: (p, k) => {
    step++;
    if (step === 1 || step % Math.max(1, Math.floor(total / FRAMES)) === 0 || step === total) {
      const c = k.procs.find((q) => q.name === 'client'), f = { step, runner: p.name, out: k.con.out.length, c: { ipc: k.counters.ipc, bytes: k.counters.bytes, switches: k.counters.switches, steps: k.steps() } };
      if (mode === 'ring') { const dv = new DataView(c.m.memory.buffer, c.m.memory.byteOffset); f.head = dv.getInt32(65536, true); f.tail = dv.getInt32(65540, true); ring = c.m.memory; f.bytes = Array.from(c.m.memory.subarray(65536 + 16, 65536 + 16 + 256)); }
      if (mode === 'post') f.queue = k.eps.get('console').queue.length;
      if (mode === 'call') f.waiting = c.status === 'blocked' || (c.m.status === 'suspended');
      frames.push(f);
    }
  } }).run();
  return { finals, frames };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env, F = S.frames;
  const k = D.stepAt(env, F.length - 1, params.rate), f = F[k];
  D.clear(ctx, w, h);
  D.text(ctx, `${params.lines} lines of ${params.len} bytes · ${params.mode}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `step ${f.step} · ${f.runner} runs`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  if (params.mode === 'ring') {
    D.label(ctx, 'shared page: 256-byte ring (16 × 16), head and tail', 12, 50);
    const cx = 12, cy = 60, cs = 8.5;
    for (let i = 0; i < 256; i++) {
      const used = ((i - f.head) & 255) < f.tail - f.head;
      D.box(ctx, cx + (i % 16) * cs, cy + Math.floor(i / 16) * cs, cs - 1, cs - 1, used ? C.ink : C.fill, null);
    }
    const mark = (pos, col, txt, dy) => { const i = pos & 255; D.box(ctx, cx + (i % 16) * cs - 1, cy + Math.floor(i / 16) * cs - 1, cs + 1, cs + 1, null, col); D.text(ctx, txt, 162, cy + 12 + dy, { color: col, mono: true, size: 10.5 }); };
    mark(f.head, C.acc, `head ${f.head} (console has read)`, 0); mark(f.tail, C.mut, `tail ${f.tail} (client has written)`, 18);
    D.text(ctx, `${f.tail - f.head} bytes published, not yet released`, 162, cy + 48, { bold: true });
    D.text(ctx, 'the client writes bytes in place; the console', 162, cy + 76, { size: 10.5, color: C.mut });
    D.text(ctx, 'releases them by moving head after a batch;', 162, cy + 90, { size: 10.5, color: C.mut });
    D.text(ctx, 'the kernel copies nothing', 162, cy + 104, { size: 10.5, color: C.mut });
  } else if (params.mode === 'post') {
    D.label(ctx, `the endpoint's queue in the kernel: ${params.queue} slots`, 12, 50);
    for (let i = 0; i < params.queue; i++) D.box(ctx, 12 + i * 36, 62, 32, 32, i < f.queue ? C.ink : C.fill, C.hair);
    D.text(ctx, `${f.queue} queued`, 12, 116, { bold: true });
    D.text(ctx, 'each post copies the line into the kernel and returns; the client waits only when the queue is full', 12, 140, { size: 10.5, color: C.mut });
  } else {
    D.label(ctx, 'synchronous call: no buffer anywhere', 12, 50);
    D.box(ctx, 12, 62, 32, 32, f.runner === 'console' ? C.ink : C.fill, C.hair);
    D.text(ctx, f.runner === 'console' ? 'the console holds the line; the client waits for done' : 'the client builds the next line', 56, 82, { size: 11 });
    D.text(ctx, 'every line: two copies of the request, two of the reply, two context switches', 12, 140, { size: 10.5, color: C.mut });
  }
  D.label(ctx, 'console device', 420, 50); D.text(ctx, `${f.out} of ${params.lines * params.len} bytes`, 420, 68, { mono: true });
  // comparison
  const rows = [['IPC crossings', 'ipc'], ['bytes copied', 'bytes'], ['context switches', 'switches'], ['guest steps', 'steps']];
  const top = 222; D.rule(ctx, 0, top - 14, w, top - 14, C.hair);
  rows.forEach(([name, key], r) => {
    const y = top + r * 46, max = Math.max(1, ...MODES.map((m) => S.finals[m][key]));
    D.label(ctx, name, 12, y + 4);
    MODES.forEach((m, j) => {
      const yy = y + 9 + j * 11, v = S.finals[m][key], bw = (v / max) * 360;
      D.text(ctx, m, 120, yy + 8, { size: 9.5, color: m === params.mode ? C.acc : C.mut, align: 'right' });
      D.box(ctx, 126, yy, Math.max(1, bw), 9, C.fill2, null);
      if (m === params.mode) D.box(ctx, 126, yy, Math.max(1, (f.c[key] / max) * 360), 9, C.acc, null);
      D.text(ctx, v.toLocaleString('en-US'), 126 + bw + 6, yy + 8, { size: 9.5, mono: true, color: m === params.mode ? C.acc : C.ink });
    });
  });
};
