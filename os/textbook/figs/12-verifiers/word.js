// Figure 12.3 — the verifier on `word`, without links (left) and with them (right): before each instruction, the
// interval of $off and the top of the operand stack, from lib/os6.js verify with trace. Without links, the check
// off + 4 <= 112 narrows nothing, and the load (red) is rejected; with links it narrows $off to [0, 108].
const S = require('../_svg.js');
const O = require('book:lib/os6');
const P = require('book:lib/programs-12');
const D = require('book:lib/draw');
const { wat } = require('book:lib/wat');
module.exports = () => {
  const L = D.funcLines(P.word, 'run').lines, rs = [false, true].map((links) => O.verify(wat(P.word), { links, trace: true }));
  const firstState = (r) => { const m = new Map(); for (const t of r.trace) if (t.state && !m.has(t.pc)) m.set(t.pc, t.state); return m; };
  const st = rs.map(firstState);
  const top = 50, lh = 17, cx = [250, 470];
  let b = S.text(16, 18, 'word: before each instruction', 'lbl mut');
  ['without links', 'with links (the fix)'].forEach((t, i) => { b += S.text(cx[i], 18, t, 'lbl mut') + S.text(cx[i], 34, '$off', 'mut') + S.text(cx[i] + 100, 34, 'top of stack', 'mut'); });
  L.forEach((line, pc) => {
    const y = top + pc * lh;
    b += S.text(16, y, String(pc).padStart(2, ' '), 'mut', 'start', S.mono) + S.text(40, y, line, '', 'start', S.mono);
    rs.forEach((r, i) => {
      const s = st[i].get(pc), rej = !r.ok && r.pc === pc;
      if (rej) { b += S.rect(cx[i] - 6, y - 12, 210, lh, 'f-sel acc', 'stroke-width="1"') + S.text(cx[i], y, 'rejected: load at 16…274', 'acc'); return; }
      if (!s) { b += S.text(cx[i], y, !r.ok && pc > r.pc ? '' : '—', 'mut'); return; }
      const t = s.stack[s.stack.length - 1];
      const narrowed = i === 1 && pc >= 9 && pc <= 12 && s.locals[1].hi < 255;
      b += S.text(cx[i], y, O.show(s.locals[1]), narrowed ? 'acc' : '', 'start', S.mono);
      if (t) b += S.text(cx[i] + 100, y, O.show(t.v) + (t.links.length ? ` = ${t.links.map(({ l, d }) => (l === 1 ? '$off' : '$len') + (d ? ` + ${d}` : '')).join(', ')}` : ''), '', 'start', S.mono);
    });
  });
  const y = top + L.length * lh + 8;
  b += S.text(16, y, `without links: rejected at pc ${rs[0].pc} after ${rs[0].work} instructions; with links: accepted after ${rs[1].work}, result ${O.show(rs[1].result)}`, 'mut');
  return S.svg(680, y + 12, b);
};
if (require.main === module) process.stdout.write(module.exports());
