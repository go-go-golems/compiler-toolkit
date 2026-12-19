// Figure 2.1 — the control-flow graph of sum, read from compiler-toolkit's own IR (CTK.lift): each block with its
// parameters and values, each edge with the arguments its jump passes. Nothing here is typed in by hand.
const S = require('../_svg.js');
const CTK = require('book:lib/ctk'), { wat } = require('book:lib/wat'), P = require('book:lib/programs');
module.exports = () => {
  const f = CTK.lift(wat(P.sum)).ir.fn('f0');
  const B = Object.fromEntries(f.blocks.map((b) => [b.name, b]));
  const pos = { entry: [40, 20], loop1: [40, 124], next2: [380, 124], end3: [40, 262] }, W = 260, lh = 15;
  const boxH = (b) => 24 + b.values().length * lh;
  let s = '';
  for (const b of f.blocks) {
    const [x, y] = pos[b.name], h = boxH(b);
    s += S.rect(x, y, W, h, b.name === 'loop1' ? 'f-fill' : 'f-paper');
    s += S.text(x + 8, y + 15, b.name + (b.params.length ? `(${b.params.map((p) => '%' + p.id).join(', ')})` : ''), 'b', 'start', S.mono);
    b.values().forEach((v, i) => { const t = String(v); s += S.text(x + 14, y + 32 + i * lh, t, t.endsWith('= arg') ? 'mut' : t.startsWith('jump') || t.startsWith('br ') || t.startsWith('ret') ? 'acc' : '', 'start', S.mono); });
  }
  const bottom = (n) => [pos[n][0], pos[n][1] + boxH(B[n])], args = (b) => b.terminator.args.map((a) => '%' + a.id);
  // entry → loop1, with the arguments that start the loop
  s += S.arrow(pos.entry[0] + 60, bottom('entry')[1], pos.loop1[0] + 60, pos.loop1[1], 'ink', 1.4);
  s += S.text(pos.entry[0] + 68, bottom('entry')[1] + 20, `(${args(B.entry).join(', ')}): n = %0, acc = 0`, 'mut');
  // loop1 → next2 when %2 is 0, loop1 → end3 when it is not
  const ly = pos.loop1[1] + 46;
  s += S.arrow(pos.loop1[0] + W, ly, pos.next2[0], ly, 'ink', 1.4);
  s += S.text(pos.loop1[0] + W + 8, ly - 6, 'n ≠ 0', 'mut');
  s += S.arrow(pos.loop1[0] + 60, bottom('loop1')[1], pos.end3[0] + 60, pos.end3[1], 'ink', 1.4);
  s += S.text(pos.loop1[0] + 68, bottom('loop1')[1] + 22, 'n = 0', 'mut');
  // next2 → loop1: the back edge, with the new values of n and acc
  const nb = bottom('next2'), bx = pos.next2[0] + W / 2, by = nb[1] + 18, lx = pos.loop1[0] + W - 40;
  s += S.path(`M${bx},${nb[1]} L${bx},${by} L${lx},${by} L${lx},${bottom('loop1')[1]}`, 'acc', 1.4, 'fill="none" marker-end="url(#ara)"');
  s += S.text(lx + 10, by + 16, `back edge (${args(B.next2).join(', ')}): n − 1 and acc + n become the new %1, %3`, 'acc');
  return S.svg(680, pos.end3[1] + boxH(B.end3) + 10, s);
};
if (require.main === module) process.stdout.write(module.exports());
