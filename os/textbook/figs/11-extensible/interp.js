// Figure 11.1 — where an interpreted filter's steps go: one bar per bytecode instruction of the console-write filter,
// interpreted once on a console write, split by the part of INTERP that executed each step (lib/filter11.js,
// interpRoles); on the right, what the same instruction costs compiled.
const S = require('../_svg.js');
const F = require('book:lib/filter11');
const SRC = 'to == console && op == write && byte[len - 1] == 10';
function data() {
  const w = F.workload(), f = F.parse(SRC), view = w.views[10];
  const R = F.interpRoles(), x = F.filter(f, { mode: 'interpreted' }).match(view, { trace: true });
  const code = F.bytecode(f.root, f.params), per = code.map(() => ({ fetch: 0, dispatch: 0, stack: 0, work: 0, setup: 0 }));
  let k = -1; const setup = { setup: 0 };
  for (const e of x.events) { if (e.pc === 5) k++; if (k < 0) setup.setup++; else per[k][R[e.pc]]++; }
  // compiled cost of each instruction: the steps a compiled run spends in that instruction's WebAssembly sequence
  const nodes = F.postorder(f.root), lens = nodes.map((v) => F.compileBody({ kind: v.kind, ...v.attrs, args: [] }, f.params).length);
  const owner = []; lens.forEach((n, i) => { for (let j = 0; j < n; j++) owner.push(i); }); owner.push(nodes.length);   // the function's end is RET
  const cx = F.filter(f).match(view, { trace: true }), comp = code.map(() => 0);
  for (const e of cx.events) comp[owner[e.pc]]++;
  return { code, per, setup: setup.setup, total: x.steps, comp, compiled: cx.steps };
}
module.exports = () => {
  const d = data(), roles = ['fetch', 'dispatch', 'stack', 'work'], cls = { fetch: 'f-mut', dispatch: 'f-fill2', stack: 'f-paper', work: 'f-acc' };
  const top = 46, rh = 17, x0 = 112, scale = 0.62, max = Math.max(...d.per.map((p) => roles.reduce((s, r) => s + p[r], 0)));
  let b = S.text(16, 18, `interpreted: ${d.total} steps for ${d.code.length} instructions`, 'lbl mut') + S.text(664, 18, `compiled: ${d.compiled}`, 'lbl mut', 'end');
  // legend
  let lx = 16; for (const r of roles) { b += S.rect(lx, 26, 10, 10, cls[r], r === 'work' || r === 'fetch' ? 'stroke="none"' : '') + S.text(lx + 14, 35, r, r === 'work' ? 'acc' : 'mut'); lx += 74; }
  b += S.text(lx + 10, 35, `(and ${d.setup} steps of setup before the first)`, 'mut');
  d.code.forEach((c, i) => {
    const y = top + i * rh; let x = x0;
    b += S.text(16, y + 12, c.text, '', 'start', S.mono);
    for (const r of roles) { const n = d.per[i][r]; if (!n) continue; b += S.rect(x, y + 2, n * scale * 8 / 8 * 5.2, rh - 5, cls[r], r === 'work' || r === 'fetch' ? 'stroke="none"' : ''); x += n * scale * 5.2; }
    const tot = roles.reduce((s, r) => s + d.per[i][r], 0);
    b += S.text(x + 6, y + 12, tot, 'mut');
    b += S.text(640, y + 12, d.comp[i], i === 10 ? 'acc' : '', 'end', S.mono);
  });
  const y = top + d.code.length * rh + 8;
  b += S.line(x0, y, x0 + max * scale * 5.2, y, 'hair', 1);
  for (const n of [0, 40, 80]) b += S.text(x0 + n * scale * 5.2, y + 14, n, 'mut', 'middle');
  b += S.text(x0 + max * scale * 5.2 + 40, y + 14, 'steps per instruction', 'mut');
  b += S.text(640, y + 14, 'compiled', 'mut', 'end');
  return S.svg(680, y + 24, b);
};
module.exports.data = data;
if (require.main === module) process.stdout.write(module.exports());
