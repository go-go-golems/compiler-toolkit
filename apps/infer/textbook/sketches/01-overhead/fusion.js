// y = relu(a + b) · c as three loops and as one: the same arithmetic, different traffic to memory.
const D = require('book:lib/draw');
exports.meta = {
  title: 'Three loops or one', chapter: '1', size: [640, 420],
  about: 'Left, one kernel after another, each writing an array for the next. Right, the fused kernel does all three operations on one number before it takes the next. Both get one read or write of memory per step.',
  params: { n: { value: 8, min: 2, max: 14, step: 1, label: 'numbers in each array' }, step: { value: -1, min: -1, max: 160, step: 1, label: 'reads and writes (−1 plays)' }, rate: { value: 8, min: 1, max: 30, step: 1, label: 'per second' } },
};
const OPS = [['s', 'a', 'b', '+'], ['r', 's', null, 'relu'], ['y', 'r', 'c', '·']];
exports.setup = ({ params: { n } }) => {
  const r = D.seeded(3), v = () => Math.round(9 * (2 * r() - 1)), a = Array.from({ length: n }, v), b = Array.from({ length: n }, v), c = Array.from({ length: n }, () => 1 + Math.floor(3 * r())), s = a.map((x, i) => x + b[i]), q = s.map((x) => Math.max(0, x)), y = q.map((x, i) => x * c[i]);
  const three = [], one = [];
  for (const [out, p, q2] of OPS) for (let i = 0; i < n; i++) { three.push(['read', p, i]); if (q2) three.push(['read', q2, i]); three.push(['write', out, i]); }
  for (let i = 0; i < n; i++) one.push(['read', 'a', i], ['read', 'b', i], ['read', 'c', i], ['write', 'y', i]);
  return { val: { a, b, c, s, r: q, y }, three, one };
};
exports.draw = (ctx, env) => {
  const { n } = env.params, { val, three, one } = env.state, k = D.stepAt(env, three.length, env.params.rate), c = Math.min(22, 236 / n); D.clear(ctx, env.w, env.h);
  [['three kernels', three, ['a', 'b', 's', 'r', 'c', 'y'], 20], ['one fused kernel', one, ['a', 'b', 'c', 'y'], 340]].forEach(([title, prog, rows, X]) => {
    const done = Math.min(k, prog.length), cur = k <= prog.length ? prog[done - 1] : null, wrote = new Set(prog.slice(0, done).filter((p) => p[0] === 'write').map((p) => p[1] + p[2]));
    D.text(ctx, title, X, 24, { bold: true, size: 12.5 });
    rows.forEach((name, q) => { const Y = 38 + 34 * q, input = 'abc'.includes(name); D.text(ctx, { s: 's = a+b', r: 'relu(s)', y: 'y' }[name] || name, X, Y + 16, { mono: true, size: 10 });
      for (let i = 0; i < n; i++) { const on = cur && cur[1] === name && cur[2] === i, have = input || wrote.has(name + i); D.box(ctx, X + 48 + i * c, Y, c - 1, 23, on ? (cur[0] === 'write' ? D.C.acc : D.C.ink) : have ? D.C.fill2 : D.C.paper); if (have && c > 13) D.text(ctx, val[name][i], X + 48 + i * c + (c - 1) / 2, Y + 16, { align: 'center', size: 10, color: on ? D.C.paper : D.C.ink }); } });
    const reads = prog.slice(0, done).filter((p) => p[0] === 'read').length, y = 38 + 34 * 6 + 18; D.text(ctx, `reads ${reads}   writes ${done - reads}`, X + 48, y, { mono: true }); D.text(ctx, done === prog.length ? 'done' : cur ? `${cur[0]} ${{ s: 's', r: 'relu(s)' }[cur[1]] || cur[1]}[${cur[2]}]` : '', X + 48, y + 18, { mono: true, color: D.C.acc });
    const code = title === 'three kernels' ? ['for (i …) s[i] = a[i] + b[i];', 'for (i …) r[i] = max(0, s[i]);', 'for (i …) y[i] = r[i] * c[i];'] : ['for (i …)', '  y[i] = max(0, a[i] + b[i]) * c[i];'];
    const loop = title === 'three kernels' && cur ? OPS.findIndex((o) => prog.slice(done - 1).find((p) => p[0] === 'write')[1] === o[0]) : -1; code.forEach((l, i) => D.text(ctx, l, X, y + 48 + 16 * i, { mono: true, size: 10.5, color: i === loop ? D.C.acc : D.C.ink }));
  });
  D.text(ctx, `The same ${3 * n} arithmetic operations. ${three.length} reads and writes against ${one.length}, and no room for two arrays in between.`, 20, 408, { bold: true });
};
