// lib/branches.js: the graph of §14.7 with times, as calls for lib/streams.js. The large results take 10 µs, the small ones 4.
const O = require('book:lib/order'), S = require('book:lib/streams');
function calls(k = 3) { const nodes = O.branches(k), { order } = O.bestOrder(nodes); return { nodes, order, calls: order.map((n) => ({ name: nodes[n].name, us: nodes[n].bytes > 4 ? 10 : 4, needs: nodes[n].reads.map((r) => order.indexOf(r)) })), blocks: S.blocksOf(nodes, order) }; }
module.exports = { calls };
