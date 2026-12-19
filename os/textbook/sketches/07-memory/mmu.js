// mmu.js — the software MMU of §7.7 and §7.8, one memory access at a time. Every load and store of the program is a
// call of a translation function that the MMU pass added; the sketch shows the access, its translation through the process's page
// table, the page tables of every process, the frames with their reference counts, and what the kernel has copied.
const D = require('book:lib/draw');
const T = require('book:lib/mmu-07');
const P = require('book:lib/programs'), Q = require('book:lib/programs-07');
const M = require('book:lib/mem7');
const C = D.C;

const PROGRAMS = { sparse: [Q.sparse, {}], forker: [Q.forker, {}], hello: [P.hello, {}], list: [Q.list(20), { entry: 'walk' }] };

exports.meta = {
  title: 'Software MMU',
  chapter: '7',
  about: 'Each load and store goes through a page table in memory: watch the translations, the page faults, a fork and its copy-on-write faults.',
  size: [640, 420],
  params: {
    program: { value: 'forker', options: ['sparse', 'forker', 'hello', 'list'] },
    fork: { value: 'copy-on-write', options: ['copy-on-write', 'eager'] },
    tlb: { value: 'off', options: ['off', 'on'] },
    flush: { value: 'on', options: ['on', 'off'] },
    step: { value: -1, min: -1, max: 80, step: 1, label: 'memory access (−1 plays)' },
    rate: { value: 2, min: 1, max: 20, step: 1, label: 'accesses per second' },
  },
};

exports.setup = ({ params }) => {
  const [src, o] = PROGRAMS[params.program];
  const r = T.trace(src, { ...o, tlb: params.tlb === 'on', cow: params.fork === 'copy-on-write', flush: params.flush === 'on', snapshots: true });
  return { r, n: r.accesses.length };
};

const hex = (v, n = 6) => '0x' + (v >>> 0).toString(16).padStart(n, '0');

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env, r = S.r;
  // access 0 shows the state just after the fork, or at the last access when the program does not fork
  const k = D.stepAt(env, S.n, params.rate), a = k > 0 ? r.accesses[k - 1] : null;
  const snap = k > 0 ? r.tables[k - 1] : r.forks.length ? r.forks[0].after : r.tables[r.tables.length - 1];
  const fork = r.forks.find((f) => f.at === k);
  D.clear(ctx, w, h);
  D.text(ctx, `Software MMU · ${params.program}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, k ? `access ${k} of ${S.n}` : `${S.n} memory accesses`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // the access and its translation
  D.label(ctx, 'the access', 12, 50);
  if (a) {
    D.text(ctx, `process ${a.pid}: ${a.kind === 'r' ? 'load' : 'store'} of ${a.width} byte${a.width > 1 ? 's' : ''}`, 12, 68, { size: 11 });
    D.box(ctx, 12, 78, 86, 22, C.sel, C.acc); D.text(ctx, `page ${a.va >>> 16}`, 55, 93, { align: 'center', mono: true, color: C.acc });
    D.box(ctx, 98, 78, 100, 22, C.fill2, null); D.text(ctx, `+ ${hex(a.va & 0xffff, 4)}`, 148, 93, { align: 'center', mono: true });
    D.text(ctx, `virtual ${hex(a.va)}`, 12, 118, { mono: true, size: 10.5 });
    const how = a.hit ? 'TLB hit: no table lookup' : a.fault ? 'page fault: the kernel fixed the entry' : 'table lookup';
    D.text(ctx, how, 12, 136, { size: 10.5, color: a.fault ? C.acc : C.ink, bold: a.fault });
    D.text(ctx, `physical ${hex(a.pa)}  (frame ${a.pa >>> 16})`, 12, 154, { mono: true, size: 10.5, color: C.acc });
  } else { D.text(ctx, 'step forward to the first load or store', 12, 68, { color: C.mut }); D.text(ctx, r.forks.length ? 'shown: the tables just after the fork' : 'shown: the tables at the last access', 12, 86, { size: 10.5, color: C.mut }); }
  if (fork) D.text(ctx, `then process ${fork.parent} forked: child ${fork.child}`, 12, 174, { size: 10.5, color: C.acc, bold: true });
  // page tables: the present entries of every process
  const tx = 224;
  D.label(ctx, 'page tables (present entries)', tx, 50);
  if (snap) snap.procs.forEach((p, j) => {
    const x = tx + j * 140; D.text(ctx, `process ${p.pid}`, x, 68, { bold: true, size: 10.5 });
    const present = p.ptes.map((e, v) => [v, e]).filter(([, e]) => e & M.PTE.PRESENT).slice(0, 7);
    if (!present.length) D.text(ctx, 'none', x, 86, { size: 10.5, color: C.mut });
    present.forEach(([v, e], i) => {
      const on = a && a.pid === p.pid && v === (a.va >>> 16);
      D.text(ctx, `${String(v).padStart(3)} → ${e >>> 16}${e & M.PTE.WRITABLE ? ' w' : ''}${e & M.PTE.COW ? ' cow' : ''}`, x, 86 + i * 15, { mono: true, size: 10.5, color: on ? C.acc : C.ink });
    });
  });
  // frames and reference counts
  const fy = 210;
  D.label(ctx, 'frames in use (reference counts); frame 0 holds the tables', 12, fy);
  if (snap) {
    let x = 12;
    snap.refs.forEach((c, f) => { if (f === 0 || !c) return; const on = a && (a.pa >>> 16) === f; D.box(ctx, x, fy + 10, 44, 30, on ? C.sel : C.fill2, on ? C.acc : null); D.text(ctx, `f${f}`, x + 22, fy + 24, { align: 'center', size: 10.5, color: on ? C.acc : C.ink, bold: true }); D.text(ctx, `×${c}`, x + 22, fy + 36, { align: 'center', size: 9.5, color: C.mut }); x += 50; });
  }
  // the numbers
  const st = k > 0 ? snap.stats : r.result.stats, ny = 280;
  D.label(ctx, k ? 'so far' : 'the whole run', 12, ny);
  [['page faults that zeroed a frame', st.zeroFaults], ['copy-on-write faults', st.cowFaults], ['bytes copied', st.bytesCopied.toLocaleString('en-US')], ['frames in use at most', st.peakFrames]].forEach(([s, v], i) => {
    D.text(ctx, s, 12, ny + 18 + i * 16, { size: 10.5, color: C.mut }); D.text(ctx, String(v), 250, ny + 18 + i * 16, { mono: true, size: 10.5, align: 'right', color: s === 'bytes copied' ? C.acc : C.ink });
  });
  D.label(ctx, 'console output', 330, ny);
  const outs = k > 0 ? snap.out : r.result.procs.map((p) => p.output);
  outs.forEach((o, i) => D.text(ctx, `process ${i + 1}: ${JSON.stringify(o).slice(1, -1)}`, 330, ny + 18 + i * 16, { mono: true, size: 10.5 }));
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `fork: ${params.fork} · TLB ${params.tlb}${params.tlb === 'on' ? `, flushed when a table changes: ${params.flush}` : ''}`, 12, h - 16, { size: 10.5, color: params.flush === 'off' && params.tlb === 'on' ? C.acc : C.mut });
};
