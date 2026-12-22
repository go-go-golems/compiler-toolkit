// lib/gate.js: the running example of Chapter 7: y = x * max(0.2 * x + 0.5, 0), as an export writes it, in four operations.
const { Net } = require('book:lib/ir4'), { tensor } = require('book:lib/tensor');
function gate(n) { const shape = [n / 64, 64], fn = Net.module().fn('gate', ['x'], (b, x) => { const c = (z) => b.weight({ value: tensor([], Float32Array.of(z)) }); b.ret(b.mul(x, b.relu(b.add(b.mul(x, c(0.2)), c(0.5))))); }); fn.meta = { inputs: [shape], output: shape }; return fn; }
module.exports = { gate };
