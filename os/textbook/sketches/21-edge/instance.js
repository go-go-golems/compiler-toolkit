// instance.js — one OS-12 instance serving two requests of one function, one machine step at a time.
// Left: the start of its linear memory (4,096 bytes, 64 to a row, for crc; 256 bytes as characters for greet); dark
// cells are non-zero, red cells were written by the current request (or by init). Right: the phase, the request, the response so far and the costs. The bottom strip
// is the whole run: init (red), the two requests, and the reset between them.
const D = require('book:lib/draw');
const P = require('book:lib/programs-21');
const { OS12 } = require('book:lib/os12');
const C = D.C;
const BODIES = { crc: ['hello', 'world'], greet: ['alice@example.com', 'bob'] };

exports.meta = {
  title: 'OS-12: one instance',
  chapter: '21',
  about: 'One instance of a tenant’s function serves two requests. Compare a cold start with a start from the snapshot, and an instance reset between requests with one that is not.',
  size: [640, 420],
  params: {
    fn: { value: 'crc', options: ['crc', 'greet'] },
    start: { value: 'cold', options: ['cold', 'snapshot'] },
    reset: { value: 'on', options: ['on', 'off'] },
    step: { value: -1, min: -1, max: 400, step: 1, label: 'frame (−1 plays)' },
    rate: { value: 20, min: 1, max: 60, step: 1, label: 'frames per second' },
  },
};

exports.setup = ({ params }) => {
  const ev = [];   // one entry per machine step: { req, phase, writes: [[addr, value]…], out }, and one per reset
  let init = null, initBytes = 0, first = true;
  const os = new OS12({
    start: params.start, keepAlive: 1e9, reset: params.reset === 'on',
    onStep: (e, inst, r) => {
      if (first) { init = inst.m.memory.slice(); first = false; }   // memory as the new instance started (approximately: after step 1)
      const w = []; if (e.mem && e.mem.kind === 'store') for (let a = e.mem.at; a < e.mem.at + e.mem.width; a++) w.push([a, inst.m.memory[a]]);
      ev.push({ req: r.id, phase: r.phase, writes: w, out: r.out.length });
    },
    onDone: (r, inst) => { if (params.reset === 'on') { const img = os.tenants[inst.tenant].image; ev.push({ req: r.id, phase: 'reset', writes: [...inst.dirty].map((a) => [a, img[a]]), out: r.out.length, reset: inst.dirty.size }); } },
  });
  const t = os.deploy('t', { src: P[params.fn], burst: 1e7, cap: 1e6 });
  BODIES[params.fn].forEach((b, i) => os.submit({ at: i * 1000000, tenant: 't', input: b }));
  const rep = os.run();
  // the memory the instance started with: the module's data segments (cold) or the snapshot's
  const mod = params.start === 'snapshot' ? t.snap : t.mod; const mem0 = new Uint8Array(4096);
  for (const d of mod.datas) for (let i = 0; i < d.bytes.length && d.offset + i < 4096; i++) mem0[d.offset + i] = d.bytes[i];
  const chunk = Math.max(1, Math.ceil(ev.length / 400));
  return { ev, rep, mem0, chunk, frames: Math.ceil(ev.length / chunk), bodies: BODIES[params.fn], initBytes };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env;
  const k = D.stepAt(env, S.frames, params.rate), upto = Math.min(S.ev.length, k * S.chunk);
  const mem = S.mem0.slice(), hot = new Uint8Array(4096);
  let cur = upto ? S.ev[upto - 1] : null;
  for (let i = 0; i < upto; i++) {
    const e = S.ev[i];
    if (i > 0 && e.req !== S.ev[i - 1].req) hot.fill(0);
    for (const [a, v] of e.writes) if (a < 4096) { mem[a] = v; hot[a] = e.phase === 'reset' ? 0 : 1; }
  }
  D.clear(ctx, w, h);
  D.text(ctx, `OS-12 · one instance of ${params.fn} · ${params.start} start · reset ${params.reset}`, 12, 20, { bold: true, size: 13 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // memory map
  const V = params.fn === 'crc' ? { n: 4096, cols: 64, cs: 4, chars: false } : { n: 256, cols: 16, cs: 18, chars: true };
  const mx = 50, my = 56, rows = V.n / V.cols, cs = V.cs;
  D.label(ctx, `linear memory, bytes 0–${(V.n - 1).toLocaleString('en-US')}`, mx, 48);
  D.box(ctx, mx, my, V.cols * cs, rows * cs, C.paper, C.hair);
  for (let a = 0; a < V.n; a++) {
    const x = mx + (a % V.cols) * cs, y = my + Math.floor(a / V.cols) * cs;
    if (V.chars) { if (mem[a]) { D.box(ctx, x + 1, y + 1, cs - 2, cs - 2, hot[a] ? C.sel : C.fill2, null); D.text(ctx, D.chr(mem[a]) || '·', x + cs / 2, y + 13, { mono: true, size: 11, align: 'center', color: hot[a] ? C.acc : C.ink }); } }
    else if (mem[a]) { ctx.fillStyle = hot[a] ? C.acc : C.ink; ctx.fillRect(x, y, cs, cs); }
  }
  for (let r = 0; r < rows; r += rows / 4) D.text(ctx, String(r * V.cols), mx - 4, my + r * cs + 9, { size: 9.5, color: C.mut, align: 'right' });
  // state
  const sx = 390, R = S.rep.requests;
  const phase = !cur ? 'not started' : cur.phase === 'init' ? 'init (cold start)' : cur.phase === 'reset' ? 'reset to the snapshot' : `handle, request ${cur.req + 1}`;
  D.label(ctx, 'phase', sx, 56); D.text(ctx, upto >= S.ev.length ? 'both requests done' : phase, sx, 74, { bold: true, color: cur && (cur.phase === 'init' || cur.phase === 'reset') ? C.acc : C.ink });
  D.label(ctx, 'requests', sx, 102);
  R.forEach((r, i) => {
    const y = 120 + i * 40, started = cur && (cur.req > r.id || cur.req === r.id), done = cur && (cur.req > r.id || (upto >= S.ev.length));
    D.text(ctx, `${i + 1}. ${JSON.stringify(r.input)}`, sx, y, { mono: true, color: started ? C.ink : C.mut });
    const out = !started ? '' : done ? r.output : r.output.slice(0, cur.req === r.id ? cur.out : r.output.length);
    D.text(ctx, `→ ${JSON.stringify(out).slice(1, -1)}`, sx + 10, y + 16, { mono: true, size: 10.5, color: r.start && done && r.output !== `hello, ${r.input}\n` && params.fn === 'greet' ? C.acc : C.ink });
  });
  D.label(ctx, 'start of each request', sx, 214);
  R.forEach((r, i) => D.text(ctx, `${i + 1}. ${r.start}: ${r.initSteps.toLocaleString('en-US')} init steps, ${r.bytes.toLocaleString('en-US')} bytes copied`, sx, 232 + i * 16, { size: 10.5, color: C.ink }));
  // footer: steps so far and the strip of the whole run
  const steps = S.ev.slice(0, upto).filter((e) => e.phase !== 'reset').length;
  D.rule(ctx, 0, h - 62, w, h - 62, C.hair);
  D.text(ctx, `steps ${steps.toLocaleString('en-US')} of ${S.ev.filter((e) => e.phase !== 'reset').length.toLocaleString('en-US')}`, 12, h - 42, { mono: true, bold: true });
  const bx = 12, bw = w - 24, by = h - 30;
  let x = bx; const n = S.ev.length;
  for (let i = 0; i < n;) {
    let j = i; while (j < n && S.ev[j].phase === S.ev[i].phase && S.ev[j].req === S.ev[i].req) j++;
    const ww = Math.max(2, ((j - i) / n) * bw);
    ctx.fillStyle = S.ev[i].phase === 'init' || S.ev[i].phase === 'reset' ? C.acc : S.ev[i].req ? C.mut : C.ink; ctx.fillRect(x, by, ww, 12);
    x += ww; i = j;
  }
  ctx.fillStyle = C.ink; ctx.fillRect(bx + (upto / n) * bw - 1, by - 5, 2, 22);
  D.text(ctx, 'init and resets in red', w - 12, h - 42, { size: 10, color: C.mut, align: 'right' });
};
