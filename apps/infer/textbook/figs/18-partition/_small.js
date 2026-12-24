// six operations with a shortcut, for Figure 18.2 and Walkthrough 18.1.
const S = require('../_svg.js');
const OPS = [{ n: 'a', t: 'conv', c: true, args: [] }, { n: 'b', t: 'largest', c: false, args: [0] }, { n: 'c', t: 'relu', c: true, args: [0] }, { n: 'd', t: 'add', c: true, args: [1, 2] }, { n: 'e', t: 'median', c: false, args: [3] }, { n: 'f', t: 'add', c: true, args: [4, 2] }];
// at: [x, y] of each; one box
const box = (x, y, o, extra = {}) => S.rect(x - 34, y - 15, 68, 30, extra.faint ? 'f-paper' : o.c ? 'f-fill2' : 'f-paper') + (o.c || extra.faint ? '' : `<rect x="${x - 34}" y="${y - 15}" width="68" height="30" fill="none" class="acc" stroke-width="1.8"/>`) + S.text(x, y + 4, `${o.n}  ${o.t}`, extra.faint ? 'mut' : o.c ? '' : 'acc', 'middle');
const edge = (p, q) => { const [x1, y1] = p, [x2, y2] = q; return Math.abs(y1 - y2) < 1 ? S.arrow(x1 + 34, y1, x2 - 36, y2) : S.path(`M${x1 + 34},${y1} C${x1 + 58},${y1} ${x2 - 62},${y2} ${x2 - 42},${y2}`) + S.arrow(x2 - 44, y2, x2 - 36, y2); };
module.exports = { S, OPS, box, edge };
