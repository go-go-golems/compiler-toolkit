// The same addition with one number per instruction and with several.
const D = require('book:lib/draw');
exports.meta = {
  title: 'One instruction, several numbers', chapter: '1', size: [640, 400],
  about: 'c[i] = a[i] + b[i], once with ordinary instructions and once with vector instructions. Numbers that do not fill a vector are left over and take ordinary ones.',
  params: { n: { value: 18, min: 1, max: 32, step: 1, label: 'numbers in each array' }, lanes: { value: 4, options: [2, 4, 8, 16], label: 'numbers per vector' }, step: { value: -1, min: -1, max: 128, step: 1, label: 'instruction (−1 plays)' }, rate: { value: 6, min: 1, max: 24, step: 1, label: 'instructions per second' } },
};
const KIND = ['load a', 'load b', 'add', 'store c'];
function program(n, L) { const p = []; let i = 0; for (; i + L <= n; i += L) KIND.forEach((k) => p.push([k, i, L])); for (; i < n; i++) KIND.forEach((k) => p.push([k, i, 1])); return p; }
exports.setup = ({ params }) => ({ one: program(params.n, 1), many: program(params.n, params.lanes) });
exports.draw = (ctx, env) => {
  const { n, lanes } = env.params, { one, many } = env.state, s = D.stepAt(env, one.length, env.params.rate), c = Math.min(26, 520 / n); D.clear(ctx, env.w, env.h);
  [['one number per instruction', one], [`${lanes} numbers per instruction`, many]].forEach(([title, prog], q) => {
    const y = 14 + 184 * q, done = Math.min(s, prog.length), cur = prog[done - 1] && s <= prog.length ? prog[done - 1] : null, seen = { 'load a': new Set(), 'load b': new Set(), 'store c': new Set() };
    for (const [k, i, w] of prog.slice(0, done)) if (seen[k]) for (let t = 0; t < w; t++) seen[k].add(i + t);
    D.text(ctx, title, 20, y + 14, { bold: true, size: 12.5 }); D.text(ctx, `${done} of ${prog.length} instructions`, 620, y + 14, { align: 'right', color: done === prog.length ? D.C.acc : D.C.mut, bold: done === prog.length });
    [['a', 'load a'], ['b', 'load b'], ['c', 'store c']].forEach(([name, k], r) => { const Y = y + 26 + 34 * r; D.text(ctx, name, 20, Y + 18, { mono: true, size: 13 });
      for (let i = 0; i < n; i++) { const on = cur && cur[0] === k && i >= cur[1] && i < cur[1] + cur[2]; D.box(ctx, 44 + i * c, Y, c - 1, 25, on ? D.C.acc : seen[k].has(i) ? D.C.fill2 : D.C.paper); if (c > 15) D.text(ctx, r === 0 ? i % 7 : r === 1 ? (3 * i) % 5 : seen[k].has(i) ? i % 7 + (3 * i) % 5 : '', 44 + i * c + (c - 1) / 2, Y + 17, { align: 'center', color: on ? D.C.paper : D.C.ink }); }
      if (cur && cur[0] === 'add' && r === 2) { D.box(ctx, 44 + cur[1] * c, Y, cur[2] * c - 1, 25, null, D.C.acc); D.text(ctx, '+', 44 + (cur[1] + cur[2] / 2) * c, Y + 17, { align: 'center', color: D.C.acc, bold: true, size: 14 }); } });
    D.text(ctx, cur ? `${cur[2] > 1 ? 'vector ' : ''}${cur[0]}[${cur[1]}${cur[2] > 1 ? ` … ${cur[1] + cur[2] - 1}` : ''}]`.replace('add[', 'add numbers [') : done ? 'done' : '', 44, y + 146, { mono: true, color: D.C.acc });
  });
  const rest = n % lanes; D.text(ctx, `${one.length} against ${many.length} instructions: ${(one.length / many.length).toFixed(1)} times fewer.${rest ? ` ${rest} left over ${rest > 1 ? 'take' : 'takes'} ${4 * rest} of the ${many.length}.` : ' Nothing is left over.'}`, 20, 390, { bold: true });
};
