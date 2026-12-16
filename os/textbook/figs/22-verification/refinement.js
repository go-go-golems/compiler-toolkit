// Figure 22.1 — refinement as a commuting square, from real states of lib/verify22.js: a step of the correct kernel
// with three processes and its image under the abstraction function. module.exports.draw draws one square; Figure 22.2
// (refinebug.js) uses it for the step of the buggy kernel that leaves the specification.
const S = require('../_svg.js');
const P = require('book:lib/programs-22'), V = require('book:lib/verify22');
function states() {
  const m = V.scheduler({ weights: [100, 200, 300], policy: P.rr, k: 8 });
  const s1 = m.next(m.init[0]).find((t) => t.label === 'run 1; requeue').s;
  const t1 = m.next(s1).find((t) => t.label === 'run 2; block');
  const b = V.check(V.refinement(V.scheduler({ weights: [100], policy: P.rr, k: 8, wakeBug: true }), { invariant: false }));
  const tr = b.trace, bs = tr[tr.length - 2].s, bt = tr[tr.length - 1];
  return { good: { s: s1, t: t1.s, label: t1.label }, bad: { s: bs, t: bt.s, label: bt.label, why: b.why } };
}
function draw(which, x0, title) {
  const st = states(); let b = '';
  const setText = (a) => `runnable {${a.runnable.join(', ')}}  blocked {${a.blocked.join(', ')}}`;
  const conc = (x, y, s, title) => {
    let g = S.rect(x, y, 150, 62, 'f-paper') + S.text(x + 8, y + 15, title, 'lbl mut');
    s.q.forEach((p, i) => { g += S.rect(x + 8 + i * 24, y + 22, 22, 20, 'f-fill2') + S.text(x + 19 + i * 24, y + 36, p, 'b', 'middle'); });
    if (!s.q.length) g += S.text(x + 8, y + 36, 'queue empty', 'mut');
    g += S.text(x + 8, y + 56, `blocked {${s.blocked.map((v, i) => (v ? i + 1 : 0)).filter(Boolean).join(', ')}}  timers {${s.timer.map((v, i) => (v ? i + 1 : 0)).filter(Boolean).join(', ')}}`, 'mut');
    return g;
  };
  const abs = (x, y, a, bad) => S.rect(x, y, 150, 40, bad ? 'f-sel acc' : 'f-fill', bad ? 'stroke-width="1"' : '') + S.text(x + 75, y + 24, setText(a), bad ? 'acc' : '', 'middle');
  const square = (x0, title, st, ok) => {
    let g = S.text(x0, 18, title, 'lbl mut');
    const as = V.alpha(st.s), at = V.alpha(st.t), yA = 34, yC = 160;
    g += abs(x0, yA, as) + abs(x0 + 170, yA, at, !ok);
    g += conc(x0, yC, st.s, 'implementation') + conc(x0 + 170, yC, st.t, 'implementation');
    g += S.arrow(x0 + 150, yC + 31, x0 + 168, yC + 31, 'ink', 1.4) + S.text(x0 + 160, yC + 82, `step: ${st.label}`, 'b', 'middle');
    g += S.arrow(x0 + 75, yC - 2, x0 + 75, yA + 42, 'mut', 1) + S.arrow(x0 + 245, yC - 2, x0 + 245, yA + 42, ok ? 'mut' : 'acc', 1);
    g += S.text(x0 + 81, (yA + yC) / 2 + 4, 'α', 'it mut') + S.text(x0 + 251, (yA + yC) / 2 + 4, 'α', `it ${ok ? 'mut' : 'acc'}`);
    if (ok) g += S.arrow(x0 + 150, yA + 20, x0 + 168, yA + 20, 'ink', 1.4) + S.text(x0 + 160, yC + 100, 'its image is a step the specification allows', 'mut', 'middle');
    else g += S.text(x0 + 160, yC + 100, `its image: ${st.why}, not a specification state`, 'acc', 'middle');
    return g;
  };
  b += square(x0, title, st[which], which === 'good');
  return S.svg(680, 270, b);
}
module.exports = () => draw('good', 180, 'correct kernel, three processes');
module.exports.draw = draw;
module.exports.states = states;
if (require.main === module) process.stdout.write(module.exports());
