// inspector.js — the kernel inspector of §2.8. It assembles a guest program (lib/wat.js), lifts it to Mid with
// compiler-toolkit (CTK.lift), optionally instruments it with block counters (CTK.profileMid), and runs it three ways:
// the teaching machine, the browser's engine and Mid's interpreter. Left: the Wasm. Right: the Mid, each value with
// the byte offset it came from (its provenance). Footer: the three results and, if instrumented, the block counts.
const { wat } = require('book:lib/wat');
const { decode, Machine } = require('book:lib/machine');
const CTK = require('book:lib/ctk');
const P = require('book:lib/programs');
const D = require('book:lib/draw');
const C = D.C;
const ENTRY = { priority: 'priority', clamp: 'clamp', sum: 'sum', total: 'total' };
const ARGS = { priority: (a, b) => [a, b], clamp: (a, b) => [a, b, 10], sum: (a) => [a], total: (a) => [16, Math.min(a, 3)] };

exports.meta = {
  title: 'Kernel inspector',
  chapter: '2',
  about: 'Lift a guest program to Mid, instrument it, and run it on three engines. Each Mid value shows the byte of the module it came from.',
  size: [680, 560],
  still: true,
  params: {
    program: { value: 'sum', options: ['priority', 'clamp', 'sum', 'total'] },
    instrument: { value: false, label: 'instrument: count blocks (profileMid)' },
    a: { value: 5, min: 0, max: 12, step: 1, label: 'first argument (n, wait or x)' },
    b: { value: 7, min: 0, max: 12, step: 1, label: 'second argument (cap or lo)' },
  },
};

exports.setup = ({ params }) => {
  const src = P[params.program], { bytes, map } = wat.withMap(src), name = ENTRY[params.program], args = ARGS[params.program](params.a, params.b);
  const c = CTK.lift(bytes);
  const layout = params.instrument ? CTK.profileMid(c.ir, c.module, { mode: 'blocks' }) : null;
  const inst = CTK.instantiate(c, () => undefined), midResult = inst.invoke(name, args)[0];
  let counts = null;
  if (layout) { const mem = inst.export('memory').value, prof = CTK.readProfile(layout, mem.u8.subarray(layout.base, layout.base + layout.bytes)); counts = layout.blocks.map((b) => [b.name, (prof.blocks.find((x) => x.block === b.name) || { count: 0 }).count]); }
  const m = new Machine(decode(bytes), {}); m.call(name, args); m.run(); const machineResult = m.result;
  const native = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports[name](...args);
  const lines = [];
  for (const b of c.ir.fn('f0').blocks) { lines.push({ t: b.name + ':', head: true }); for (const v of b.values()) lines.push({ t: String(v), at: v.loc ? v.loc.where.split('@')[1] : null, added: v.history()[0] !== 'created by build', hist: v.history()[0] }); }
  return { src, map, lines, args, name, results: [['teaching machine', machineResult, `${m.counters.steps} steps`], ['browser engine', native, ''], ['Mid interpreter', midResult, '']], counts };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env;
  D.clear(ctx, w, h);
  D.text(ctx, `inspector · ${S.name}(${S.args.join(', ')})`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, env.params.instrument ? 'instrumented' : 'as compiled', w - 12, 20, { align: 'right', bold: true, color: env.params.instrument ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  D.label(ctx, 'wasm, byte offset', 12, 48);
  const L = D.funcLines(S.src, S.name).lines, ins = S.map.funcs[0].instrs;
  const lhL = Math.min(14, (h - 150) / Math.max(L.length, 1));
  L.forEach((l, i) => { const y = 64 + i * lhL; D.text(ctx, i < ins.length ? '0x' + ins[i].at.toString(16) : '', 12, y, { mono: true, size: 10, color: C.mut }); D.text(ctx, l, 50, y, { mono: true, size: 10 }); });
  D.label(ctx, 'mid, with each value’s source byte', 240, 48);
  const lh = Math.min(14, (h - 150) / Math.max(S.lines.length, 1)), fs = Math.min(10.5, lh - 0.5);
  S.lines.forEach((l, i) => {
    const y = 64 + i * lh;
    if (l.head) { D.text(ctx, l.t, 240, y, { mono: true, size: fs, bold: true }); return; }
    D.text(ctx, l.t, 254, y, { mono: true, size: fs, color: l.added ? C.acc : l.t.endsWith('= arg') ? C.mut : C.ink });
    D.text(ctx, l.at ? '@' + l.at : l.added ? l.hist : '', w - 12, y, { mono: true, size: Math.min(9.5, fs), align: 'right', color: l.added ? C.acc : C.mut });
  });
  D.rule(ctx, 0, h - 76, w, h - 76, C.hair);
  S.results.forEach(([who, v, extra], i) => { const x = 12 + i * 160; D.label(ctx, who, x, h - 58); D.text(ctx, `${v}`, x, h - 38, { mono: true, bold: true, size: 13 }); if (extra) D.text(ctx, extra, x + 40, h - 38, { color: C.mut, size: 10 }); });
  const agree = S.results.every((r) => r[1] === S.results[0][1]);
  D.text(ctx, agree ? 'all three agree' : 'the engines disagree', 12, h - 14, { color: agree ? C.mut : C.acc });
  if (S.counts) { D.label(ctx, 'block counts', 490, h - 58); S.counts.forEach(([b, c], i) => D.text(ctx, `${b} ${c}`, 490 + (i % 2) * 90, h - 38 + Math.floor(i / 2) * 16, { mono: true, size: 10.5, color: C.acc })); }
};
