// lib/order.js: graphs whose calls can run in more than one order, and the memory each order needs. For §14.8.
//#region bestOrder
// nodes: { bytes, reads: [numbers of other nodes] }. What is alive
// depends only on which nodes are done, not on their order. So of all
// ways to the same set of nodes, keep the one with the lowest peak
function bestOrder(nodes) {
  const has = (set, i) => (set >> i) & 1;
  const alive = (set) => nodes.reduce((sum, node, i) => {
    const readers = nodes.filter((r) => r.reads.includes(i));
    const wanted = !readers.length
      || readers.some((r) => !has(set, nodes.indexOf(r)));
    return sum + (has(set, i) && wanted ? node.bytes : 0);
  }, 0);
  let ways = new Map([[0, { peak: 0, order: [] }]]);
  for (const _ of nodes) {
    const next = new Map();
    for (const [set, way] of ways) nodes.forEach((node, i) => {
      if (has(set, i) || node.reads.some((r) => !has(set, r))) return;
      const peak = Math.max(way.peak, alive(set) + node.bytes);
      const key = set | (1 << i);
      if (!(next.get(key)?.peak <= peak))
        next.set(key, { peak, order: [...way.order, i] });
    });
    ways = next;
  }
  return [...ways.values()][0];
}
//#endregion
// what is alive while each node of an order runs, in bytes
function use(nodes, order) { const done = new Set(), last = nodes.map((_, i) => Math.max(-1, ...order.map((n, t) => (nodes[n].reads.includes(i) ? t : -1)))); return order.map((n, t) => { done.add(n); return [...done].filter((i) => last[i] < 0 || last[i] >= t || i === n).map((i) => ({ i, bytes: nodes[i].bytes })); }); }
const peakOf = (nodes, order) => Math.max(...use(nodes, order).map((u) => u.reduce((s, q) => s + q.bytes, 0)));
function allOrders(nodes) { const out = [], go = (o) => { if (o.length === nodes.length) { out.push([...o]); return; } nodes.forEach((n, i) => { if (!o.includes(i) && n.reads.every((r) => o.includes(r))) go([...o, i]); }); }; go([]); return out; }
// two branches, each with a large result in the middle; and three
const branches = (k = 2) => { const nodes = [{ name: 'x', bytes: 4, reads: [] }]; for (let b = 0; b < k; b++) { nodes.push({ name: 'ABC'[b], bytes: 32, reads: [0] }, { name: 'abc'[b], bytes: 4, reads: [nodes.length] }); } nodes.push({ name: 'y', bytes: 4, reads: Array.from({ length: k }, (_, b) => 2 + 2 * b) }); return nodes; };
module.exports = { bestOrder, use, peakOf, allOrders, branches };
