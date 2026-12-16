// stepper.js — OS-1 running one program, one crossing per step. The kernel (lib/os1.js) loads the program under the
// chosen personality, calls _start and records every system call. Left: the crossings, with the current one marked.
// Right: what the current call copied in or out, the process's table, and the console. The footer counts steps,
// crossings and bytes copied, the book's three cost units.
const { wat } = require('book:lib/wat');
const { OS1, ERRNAME } = require('book:lib/os1');
const P3 = require('book:lib/programs-03');
const D = require('book:lib/draw');
const C = D.C;

// each program, written for each personality (wrongapi is always written for the other one)
const SRC = {
  cat: (pers, size) => P3.cat({ api: pers === 'posix' ? 'posix' : 'fs', size }),
  snoop: (pers, size) => P3.cat(pers === 'posix' ? { path: '/home/bob/diary.txt', name: 'snoop', size } : { api: 'fs', path: '../bob/diary.txt', name: 'snoop', size }),
  badptr: (pers, size) => P3.cat({ api: pers === 'posix' ? 'posix' : 'fs', name: 'badptr', buf: 65500, size }),
  guess: (pers) => (pers === 'posix' ? P3.guess.replace(/"fs"/, '"posix"') : P3.guess),
  wrongapi: (pers, size) => P3.cat({ api: pers === 'posix' ? 'fs' : 'posix', size }),
};

exports.meta = {
  title: 'OS-1 stepper',
  chapter: '3',
  about: 'OS-1 runs one program under one personality. Step through its crossings and watch each system call, the bytes it copies in or out, the table of open objects, the console and the three counters.',
  size: [640, 420],
  params: {
    personality: { value: 'posix', options: ['posix', 'handles'] },
    program: { value: 'cat', options: ['cat', 'snoop', 'badptr', 'guess', 'wrongapi'] },
    size: { value: 64, min: 1, max: 256, step: 1, label: 'buffer size B (bytes per read)' },
    step: { value: -1, min: -1, max: 600, step: 1, label: 'crossing (−1 plays)' },
    rate: { value: 2, min: 1, max: 30, step: 1, label: 'crossings per second' },
  },
};

exports.setup = ({ params }) => {
  const src = SRC[params.program](params.personality, params.size);
  const r = new OS1().spawn(wat(src), { personality: params.personality, name: params.program });
  // crossing 1 is the kernel's call of _start; crossing k + 1 is system call k
  const frames = r.status === 'refused' ? [] : [{ start: true }, ...r.calls];
  return { r, frames };
};

const esc = (bytes, n) => { const s = JSON.stringify(String.fromCharCode(...bytes)).slice(1, -1); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const fmt = (v) => (v < 0 ? `${v} ${ERRNAME[v] || ''}` : String(v));

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, F = S.frames, r = S.r;
  const k = D.stepAt(env, F.length, env.params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `OS-1 · ${env.params.personality} · ${env.params.program}`, 12, 20, { bold: true, size: 13 });
  const status = r.status === 'refused' ? `refused at ${r.phase}` : k < F.length ? 'running' : r.status;
  D.text(ctx, status, w - 12, 20, { align: 'right', bold: true, color: r.status === 'refused' || r.status === 'trapped' ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  if (r.status === 'refused') {
    D.label(ctx, 'the loader', 12, 52);
    D.text(ctx, `phase: ${r.phase}`, 12, 74, { mono: true });
    D.text(ctx, r.error, 12, 94, { mono: true, color: C.acc, size: 10.5 });
    D.text(ctx, 'No instruction of the program ran: there are no crossings to step through.', 12, 124, { color: C.mut });
    D.text(ctx, `This personality's table is ${env.params.personality === 'posix' ? 'posix.open, posix.read, posix.write, posix.close' : 'fs.open_at, fs.read, fs.write, fs.close'}.`, 12, 144, { color: C.mut });
    footer(ctx, w, h, { steps: 0, crossings: 0, copied: 0 }, null);
    return;
  }
  // left: every crossing, the current one marked
  D.label(ctx, 'crossings', 12, 48);
  const lh = 15, top = 64, maxRows = Math.floor((h - 120) / lh), cur = k - 1;
  const first = Math.max(0, Math.min(F.length - maxRows, cur - Math.floor(maxRows / 2)));
  for (let i = first; i < Math.min(F.length, first + maxRows); i++) {
    const y = top + (i - first) * lh, c = F[i], on = i === cur, done = i < k;
    if (on) D.box(ctx, 8, y - 11, 292, lh, C.sel, null);
    const line = c.start ? 'kernel → _start()' : `${c.name}(${c.args.join(', ')}) → ${fmt(c.result)}`;
    D.text(ctx, String(i + 1).padStart(3, ' '), 12, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, line, 40, y, { mono: true, size: 10.5, color: on ? C.acc : done ? C.ink : C.mut });
  }
  // right: the current crossing in detail
  const x = 316, c = cur >= 0 ? F[cur] : null;
  D.label(ctx, 'this crossing', x, 48);
  if (!c) D.text(ctx, 'loaded: decode, validate, link, allocate, start passed', x, 68, { color: C.mut });
  else if (c.start) { D.text(ctx, 'the kernel calls the export _start', x, 68); D.text(ctx, 'crossings start counting here', x, 84, { color: C.mut }); }
  else {
    D.text(ctx, `${c.name}(${c.args.join(', ')})`, x, 68, { mono: true, bold: true });
    D.text(ctx, `→ ${fmt(c.result)}`, x + 200, 68, { mono: true, bold: true, color: c.result < 0 ? C.acc : C.ink });
    let y = 88;
    if (c.in) { D.text(ctx, `copy-in ${c.in.bytes.length} bytes from ${c.in.at}:`, x, y, { color: C.acc }); D.text(ctx, `"${esc(c.in.bytes, 40)}"`, x, y + 15, { mono: true, size: 10 }); y += 34; }
    if (c.out) { D.text(ctx, `copy-out ${c.out.bytes.length} bytes to ${c.out.at}:`, x, y, { color: C.acc }); D.text(ctx, `"${esc(c.out.bytes, 40)}"`, x, y + 15, { mono: true, size: 10 }); y += 34; }
    if (!c.in && !c.out) D.text(ctx, c.result < 0 ? 'refused before copying anything' : 'no bytes copied', x, y, { color: C.mut });
  }
  // the process's table after this crossing
  const table = c && !c.start ? c.table : r.calls.length ? (r.calls[0].table.slice(0, r.personality === 'posix' ? 3 : 2)) : r.table;
  const ty = 170;
  D.label(ctx, r.personality === 'posix' ? 'descriptor table' : 'handle table', x, ty);
  table.forEach((t, i) => {
    const y = ty + 18 + i * 16, changed = c && !c.start && /open/.test(c.name) && c.result === i;
    D.text(ctx, String(i), x, y, { mono: true, color: C.mut });
    D.text(ctx, t || '(free)', x + 18, y, { mono: true, size: 10.5, color: changed ? C.acc : t ? C.ink : C.mut });
  });
  // the console
  const cy = 262, outLen = c && !c.start ? c.outLen : 0, text = r.output.slice(0, outLen);
  D.label(ctx, 'console', x, cy);
  D.box(ctx, x, cy + 6, w - x - 12, 70, C.fill, C.hair);
  const lines = text.split('\n'), shown = lines.slice(-4);
  shown.forEach((l, i) => D.text(ctx, l.length > 46 ? l.slice(0, 45) + '…' : l, x + 6, cy + 22 + i * 15, { mono: true, size: 10 }));
  footer(ctx, w, h, c && !c.start ? { steps: c.steps, crossings: c.crossings, copied: c.copied } : { steps: 0, crossings: c ? 1 : 0, copied: 0 }, c, k === F.length ? r : null);
};

function footer(ctx, w, h, n, c, end) {
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `steps so far ${n.steps}`, 12, h - 16, { mono: true, bold: true });
  D.text(ctx, `crossings ${n.crossings}`, 172, h - 16, { mono: true, bold: true, color: c ? C.acc : C.ink });
  D.text(ctx, `bytes copied ${n.copied}`, 314, h - 16, { mono: true, bold: true, color: c && (c.in || c.out) ? C.acc : C.ink });
  if (end) D.text(ctx, `the run ended after ${end.counters.steps} steps`, w - 12, h - 16, { align: 'right', color: C.mut });
}
