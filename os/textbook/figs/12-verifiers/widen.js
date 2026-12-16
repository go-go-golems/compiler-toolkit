// Walkthrough 12.1 — the loop of `sum` analysed with joins and widening at its head (lib/os6.js verify, loops: 'widen'):
// the facts at the loop head on each pass, the join with the back edge, the widening, the guard that narrows $i inside
// the body, and the fixpoint.
const S = require('../_svg.js');
const O = require('book:lib/os6');
const P = require('book:lib/programs-12');
const D = require('book:lib/draw');
const { wat } = require('book:lib/wat');
module.exports = () => {
  const L = D.funcLines(P.sum, 'run'), r = O.verify(wat(P.sum), { loops: 'widen', trace: true }), T = r.trace;
  const pick = [];   // (trace index, title, caption)
  const at = (pred, from = 0) => { for (let i = from; i < T.length; i++) if (pred(T[i])) return i; return -1; };
  const h1 = at((t) => t.note === 'loop head, pass 1');
  pick.push([h1, 'pass 1: the loop head, entered once', 'The first time the verifier reaches the loop, $i and $s are 0, as the function starts them, and $len is [0, 112], the range the kernel promises.']);
  const load1 = at((t) => t.pc === 8, h1);
  pick.push([load1, 'pass 1: in the body, after the guard', 'br_if $done leaves when $i ≥ $len. On the path that stays, the verifier narrows $len to [1, 112]: $len is above 0. The load at 16 + $i reads 16, inside the view.']);
  const j = at((t) => t.note === 'join');
  pick.push([j, 'the join at the loop head', 'The back edge brings $i = 1 and $s ∈ [0, 255]. Joined with the entry state, the loop head knows $i ∈ [0, 1] and $s ∈ [0, 255]. Joining after another pass would give [0, 2] and [0, 510]: each pass adds one value, and over 32 bits that could take 2³² passes.']);
  const w = at((t) => t.note === 'widen');
  pick.push([w, 'widening', 'After two passes the verifier widens: a bound that is still moving jumps to its limit. $i and $s become ⊤, any value. The interval is now certainly stable, at the price of precision.']);
  const load3 = at((t) => t.pc === 8, w);
  pick.push([load3, 'pass 3: the guard narrows again', 'The guard still applies: on the path into the body $i < $len ≤ 112, so $i ∈ [0, 111] and the load reads 16…127, inside the view. Joining the back edge, $i ∈ [1, 112], with the entry gives [0, 112], which is inside ⊤: a fixpoint. The loop is safe for every iteration count, but nothing here bounds that count.']);
  const frames = pick.map(([idx, title, caption]) => {
    const t = T[idx], st = t.state, top = 44, lh = 14.5;
    let b = S.text(16, 18, title, 'lbl mut');
    L.lines.forEach((line, pc) => { const y = top + pc * lh, hot = pc === t.pc; if (hot) b += S.rect(12, y - 11, 250, lh, 'f-sel acc', 'stroke="none"'); b += S.text(16, y, String(pc).padStart(2, ' '), 'mut', 'start', S.mono) + S.text(40, y, line, hot ? 'acc' : '', 'start', S.mono); });
    const x = 300; b += S.text(x, 44, 'known before the marked instruction', 'lbl mut');
    L.names.forEach((n, i) => { const y = 70 + i * 22; b += S.text(x, y, n, 'mut', 'start', S.mono) + S.rect(x + 60, y - 14, 150, 20, 'f-fill') + S.text(x + 68, y, O.show(st.locals[i]), (t.note === 'widen' || t.note === 'join') && i > 0 ? 'acc' : '', 'start', S.mono); });
    b += S.text(x, 70 + L.names.length * 22 + 10, `${r.loops[1].passes} passes over the loop in all; ${r.work} instructions analysed`, 'mut');
    return { svg: S.svg(680, top + L.lines.length * lh + 6, b), caption };
  });
  return { title: 'Joining and widening at the loop head of sum', frames };
};
if (require.main === module) { const w = module.exports(); console.log(w.frames.length, w.frames.map((f) => f.caption.slice(0, 50))); }
