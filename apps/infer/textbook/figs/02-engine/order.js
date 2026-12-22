// Walkthrough 2.1: topological() on a graph with two branches, stored in a bad order.
const S = require('../_svg.js'), { topological } = require('book:lib/engine2'), { BRANCHES: G } = require('book:lib/graphs');
module.exports = () => {
  const nodes = [5, 4, 2, 1, 3, 0].map((i) => G.nodes[i]), want = topological(nodes, G.known), have = [...G.known], waiting = [...nodes], order = [], frames = [];
  const by = Object.fromEntries(nodes.map((n) => [n.outputs[0], n])), X = (n) => 14 + 92 * G.at[n.outputs[0]][0], Y = (n) => 30 + 46 * G.at[n.outputs[0]][1];
  const ok = (n) => n.inputs.every((t) => have.includes(t));
  const draw = (pick) => {
    let s = S.text(14, 16, 'graph', 'lbl mut') + S.text(404, 16, 'waiting, in file order', 'lbl mut') + S.text(588, 16, 'order so far', 'lbl mut');
    for (const n of nodes) for (const t of n.inputs) if (by[t]) s += S.line(X(by[t]) + 70, Y(by[t]) + 14, X(n), Y(n) + 14, have.includes(t) ? 'ink' : 'hair', 1.2);
    for (const n of nodes) { const k = order.indexOf(n), on = n === pick; s += S.rect(X(n), Y(n), 70, 28, k >= 0 ? 'f-fill2' : 'f-paper') + (on ? S.rect(X(n), Y(n), 70, 28, 'f-sel') : '') + S.text(X(n) + 35, Y(n) + 13, n.op, on ? 'b acc' : 'b', 'middle', 'font-size="10"') + S.text(X(n) + 35, Y(n) + 24, `→ ${n.outputs[0]}`, 'mut', 'middle', 'font-size="9.5"') + (k >= 0 ? S.text(X(n) + 2, Y(n) - 3, k + 1, 'b') : ''); }
    waiting.forEach((n, i) => { const on = n === pick, miss = n.inputs.filter((t) => !have.includes(t)); s += S.text(404, 36 + 22 * i, `${n.op}(${n.inputs.join(', ')})`, on ? 'b acc' : '') + S.text(500, 36 + 22 * i, miss.length ? `needs ${miss.join(', ')}` : on ? 'next' : 'ready too', on ? 'acc' : 'mut'); });
    order.forEach((n, i) => { s += S.text(588, 36 + 22 * i, `${i + 1}. ${n.op} → ${n.outputs[0]}`, i === order.length - 1 ? 'b' : ''); });
    return S.svg(680, 170, s);
  };
  while (waiting.length) {
    const k = waiting.findIndex(ok), p = waiting[k], other = waiting.filter((n) => n !== p && ok(n));
    frames.push({ svg: draw(p), caption: `${p.op} has every input it needs${k ? `, and it is the first in the list that does` : ''}. ${other.length ? `\`${other.map((n) => n.outputs[0]).join('`, `')}\` could be computed now as well: either choice is right.` : `Once it has run, \`${p.outputs[0]}\` exists.`}` });
    waiting.splice(k, 1); order.push(p); have.push(p.outputs[0]);
  }
  if (order.some((n, i) => n !== want[i])) throw new Error('the walkthrough and topological() disagree');
  frames.push({ svg: draw(null), caption: 'No node is waiting. Every node has a number larger than the numbers of the nodes it depends on.' });
  return { title: 'Ordering six nodes stored in a bad order', frames };
};
