// Figure 12.2 — the interval lattice, drawn for the values 0…3: every interval [lo, hi] and bottom (no value), with an
// edge from each interval to the ones just above it in the order ⊑ (containment). Red: the join of [0, 0] and
// [2, 3], the least interval containing both, computed with lib/os6.js ijoin.
const S = require('../_svg.js');
const O = require('book:lib/os6');
module.exports = () => {
  const N = 3, nodes = [];
  for (let lo = 0; lo <= N; lo++) for (let hi = lo; hi <= N; hi++) nodes.push(O.iv(lo, hi));
  const width = (a) => a.hi - a.lo;                 // rows by width: 0 at the bottom, N at the top
  const rows = [...Array(N + 1).keys()].map((wd) => nodes.filter((a) => width(a) === wd));
  const X0 = 250, Y = (wd) => 236 - wd * 52, pos = new Map();
  rows.forEach((r, wd) => r.forEach((a, i) => pos.set(a, { x: X0 + (i - (r.length - 1) / 2) * 92, y: Y(wd) })));
  const bot = { x: X0, y: Y(0) + 52 };
  const a = nodes.find((n) => n.lo === 0 && n.hi === 0), c = nodes.find((n) => n.lo === 2 && n.hi === 3);
  const j = O.ijoin(a, c), J = nodes.find((n) => n.lo === j.lo && n.hi === j.hi);
  const hot = new Set([a, c, J]);
  const lab = (n) => `[${n.lo}, ${n.hi}]`;
  const path = new Set();   // the covering edges from a and from c up to their join
  const covers = (lo, up) => O.ileq(lo, up) && width(up) === width(lo) + 1;
  for (const s of [a, c]) { let cur = s; while (cur !== J) { const next = nodes.find((n) => covers(cur, n) && O.ileq(n, J)); path.add(`${cur.lo},${cur.hi}>${next.lo},${next.hi}`); cur = next; } }
  let b = S.text(16, 18, 'intervals over 0…3, ordered by containment', 'lbl mut');
  for (const lo of nodes) for (const up of nodes) if (covers(lo, up)) {
    const p = pos.get(lo), q = pos.get(up), on = path.has(`${lo.lo},${lo.hi}>${up.lo},${up.hi}`);
    b += S.line(p.x, p.y - 10, q.x, q.y + 10, on ? 'acc' : 'mut', on ? 1.6 : 0.8);
  }
  for (const n of rows[0]) b += S.line(bot.x, bot.y - 10, pos.get(n).x, pos.get(n).y + 10, 'hair', 0.8);
  for (const [n, p] of pos) { const h = hot.has(n); b += S.rect(p.x - 26, p.y - 10, 52, 20, h ? 'f-sel acc' : 'f-paper', h ? 'stroke-width="1"' : '') + S.text(p.x, p.y + 4, lab(n), h ? 'acc' : '', 'middle', S.mono); }
  b += S.rect(bot.x - 26, bot.y - 10, 52, 20, 'f-fill') + S.text(bot.x, bot.y + 4, '⊥', '', 'middle');
  b += S.text(pos.get(rows[N][0]).x + 34, pos.get(rows[N][0]).y + 4, 'top: any value', 'mut');
  b += S.text(bot.x + 34, bot.y + 4, 'bottom: no value, unreachable', 'mut');
  // the legend on the right
  const tx = 470;
  b += S.text(tx, 50, 'a ⊑ b: a is contained in b', '');
  b += S.text(tx, 72, 'join a ⊔ b: the smallest interval', '');
  b += S.text(tx, 88, 'that covers both', '');
  b += S.text(tx, 116, `${lab(a)} ⊔ ${lab(c)} = ${lab(j)}`, 'acc', 'start', S.mono);
  b += S.text(tx, 136, 'it also contains 1, which', 'mut');
  b += S.text(tx, 152, 'neither input does', 'mut');
  b += S.text(tx, 186, 'over 32-bit values the same', 'mut');
  b += S.text(tx, 202, 'picture has 2³² rows', 'mut');
  return S.svg(680, bot.y + 22, b);
};
if (require.main === module) process.stdout.write(module.exports());
