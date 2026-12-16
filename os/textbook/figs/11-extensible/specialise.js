// Walkthrough 11.1 — specialising the template filter to $from = ANY, $to = console (0), $op = write (1), one pass at a
// time with compiler-toolkit: bind (parameters to constants), tk.std.fold, the && and || rules, then dce. Each frame
// draws the expression graph reached from the root; red marks the values the pass created.
const S = require('../_svg.js');
const F = require('book:lib/filter11');
const { tk } = require('book:lib/ctk');
const SRC = '($from == ANY || from == $from) && ($to == ANY || to == $to) && ($op == ANY || op == $op)';
const VALUES = { from: -1, to: 0, op: 1 };
const label = (v) => ({ const: String(v.attrs.n), arg: '$' + v.attrs.pname, field: v.attrs.fname, eq: '==', and: '&&', or: '||' }[v.kind] || v.kind);
function tree(root, fresh, title, caption) {
  // leaves get consecutive columns; an inner node sits over the middle of its children
  const pos = new Map(); let col = 0, depth = 0;
  const place = (v, d) => { depth = Math.max(depth, d); if (!v.args.length) pos.set(v, { x: col++, d }); else { v.args.forEach((a) => place(a, d + 1)); const xs = v.args.map((a) => pos.get(a).x); pos.set(v, { x: (Math.min(...xs) + Math.max(...xs)) / 2, d }); } };
  place(root, 0);
  const W = 680, colw = Math.min(54, (W - 40) / Math.max(1, col)), x0 = (W - colw * (col - 1)) / 2, X = (x) => x0 + x * colw, Y = (d) => 62 + d * 44;
  let b = S.text(16, 18, title, 'lbl mut') + S.text(664, 18, `${F.postorder(root).length} nodes: ${F.show(root)}`.slice(0, 96), 'mut', 'end', S.mono + ' font-size="9.5"');
  const edges = (v) => { for (const a of v.args) { b += S.line(X(pos.get(v).x), Y(pos.get(v).d) + 9, X(pos.get(a).x), Y(pos.get(a).d) - 9, 'mut', 0.8); edges(a); } };
  edges(root);
  for (const [v, p] of pos) {
    const hot = fresh.has(v), t = label(v), w = Math.max(28, t.length * 7 + 10);
    b += S.rect(X(p.x) - w / 2, Y(p.d) - 9, w, 18, hot ? 'f-sel acc' : v.kind === 'arg' ? 'f-fill2' : v.kind === 'field' ? 'f-fill' : 'f-paper', hot ? 'stroke-width="1"' : '');
    b += S.text(X(p.x), Y(p.d) + 4, t, hot ? 'acc' : v.kind === 'arg' ? 'b' : '', 'middle', S.mono);
  }
  return { svg: S.svg(680, Y(depth) + 26, b), caption };
}
module.exports = () => {
  const f = F.parse(SRC);
  let root = F.copy(f.root);
  const frames = [], seen = () => new Set(F.postorder(root));
  frames.push(tree(root, new Set(), 'input: the template, with three parameters', 'The template filter as the parser builds it: 23 nodes. The parameters (shaded, bold) are read from the parameter table on every message; the fields are read from the message.'));
  const step = (pass, title, caption) => { const before = seen(); root = root.apply(pass); const fresh = new Set(F.postorder(root).filter((v) => !before.has(v))); frames.push(tree(root, fresh, title, caption)); };
  step(F.bind(VALUES), 'after bind', 'bind replaces each parameter with a constant: ANY is −1, console is 0, write is 1. Nothing else changes, and the filter computes exactly what it did, for these values.');
  step(tk.std.fold, 'after tk.std.fold', 'fold evaluates every operation whose arguments are all constants, with the operation’s own eval: −1 == −1 is 1, and 0 == −1 and 1 == −1 are 0.');
  step(F.simplify, 'after the && and || rules', 'The rules remove clauses whose value is known: 1 || x is 1, 0 || x is x, and 1 && x is x. Folding again changes nothing, so the fixpoint stops; dce then erases the values the root no longer reaches.');
  root = root.apply(tk.seq(tk.fixpoint(tk.seq(tk.std.fold, F.simplify)), tk.std.dce));
  const done = F.postorder(root).length;
  frames[frames.length - 1].caption += ` The residual filter has ${done} nodes, and compiles to 10 steps per message instead of 33.`;
  return { title: 'Specialising the template filter', frames };
};
if (require.main === module) { const w = module.exports(); console.log(w.frames.map((f) => f.caption).join('\n')); }
