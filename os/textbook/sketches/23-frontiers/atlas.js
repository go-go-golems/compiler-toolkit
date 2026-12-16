// atlas.js — two of the book's example operating systems side by side on one workload: write "hello\n" to the
// console, through each system's own interface, measured by that system's module (lib/atlas23.js). With `exercise`
// on, systems that can do so also use their own mechanism on the way (OS-9 moves the process, OS-11 checkpoints it),
// and a fourth bar shows the bytes that mechanism moved, which are not bytes copied.
const D = require('book:lib/draw');
const A = require('book:lib/atlas23');
const C = D.C;
const NAMES = A.ATLAS.map((a) => a.os);

exports.meta = {
  title: 'Atlas of the example operating systems',
  chapter: '23',
  about: 'Choose two example operating systems and compare the steps, crossings and bytes each spends to write "hello\\n" through its own interface.',
  size: [640, 420],
  params: {
    a: { value: 'OS-0', options: NAMES },
    b: { value: 'OS-4', options: NAMES },
    exercise: { value: 'off', options: ['off', 'on'] },
  },
};

exports.setup = ({ params }) => {
  const get = (os) => (params.exercise === 'on' && A.EXERCISE[os] ? A.exercise(os) : A.measure(os));
  return { a: get(params.a), b: get(params.b) };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env;
  D.clear(ctx, w, h);
  D.text(ctx, 'the same workload on two example operating systems: write "hello\\n" to the console', 12, 20, { bold: true, size: 12.5 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const keys = [['steps', 'steps'], ['crossings', 'crossings'], ['bytes', 'bytes copied']];
  if (S.a.moved !== undefined || S.b.moved !== undefined) keys.push(['moved', 'bytes moved by the mechanism']);
  const max = Object.fromEntries(keys.map(([k]) => [k, Math.max(1, S.a[k] || 0, S.b[k] || 0)]));
  [S.a, S.b].forEach((r, i) => {
    const x = 16 + i * 312, cw = 296;
    D.text(ctx, `${r.os} ${r.name}`, x, 56, { bold: true, size: 14 });
    const words = `Chapter ${r.chapter}: ${r.adds}`.split(' '), lines = [''];
    for (const wd of words) { if ((lines[lines.length - 1] + ' ' + wd).length > 50) lines.push(wd); else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + wd).trim(); }
    lines.slice(0, 2).forEach((l, j) => D.text(ctx, l, x, 74 + j * 13, { size: 10, color: C.mut }));
    if (!r.ok) { D.text(ctx, 'not measured:', x, 110, { color: C.acc }); D.text(ctx, String(r.error || 'the output differs').slice(0, 48), x, 126, { size: 10, color: C.acc }); return; }
    keys.forEach(([k, label], j) => {
      const y = 112 + j * 48, v = r[k] || 0, bw = (v / max[k]) * (cw - 60);
      D.label(ctx, label, x, y);
      D.box(ctx, x, y + 8, Math.max(2, bw), 20, i ? C.mut : C.ink, null);
      D.text(ctx, v.toLocaleString('en-US'), x + Math.max(2, bw) + 6, y + 23, { mono: true, bold: true });
    });
    let y = 316;
    D.label(ctx, 'also counted', x, y);
    const extra = Object.entries(r.extra || {});
    if (!extra.length) D.text(ctx, 'nothing else', x, y + 18, { size: 10.5, color: C.mut });
    if (extra.length) D.text(ctx, extra.map(([k, v]) => `${k}: ${v}`).join(' · '), x, y + 18, { mono: true, size: 10.5 });
    const nl = [''];
    for (const wd of String(r.note || '').split(' ')) { if ((nl[nl.length - 1] + ' ' + wd).length > 52) nl.push(wd); else nl[nl.length - 1] = (nl[nl.length - 1] + ' ' + wd).trim(); }
    nl.slice(0, 2).forEach((l, j) => D.text(ctx, l, x, h - 58 + j * 13, { size: 10, color: C.mut }));
    D.text(ctx, `output ${JSON.stringify(r.output)}`, x, h - 24, { mono: true, size: 10, color: r.ok ? C.ink : C.acc });
  });
  D.rule(ctx, w / 2, 40, w / 2, h - 20, C.hair);
};
