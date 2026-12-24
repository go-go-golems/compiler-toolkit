// lib/graphs.js: the small graphs of §2.4, for the walkthrough and the sketch.
const n = (op, inputs, out) => ({ op, inputs, outputs: [out] });
const BRANCHES = { known: ['x', 'W', 'V'], at: { a: [0, 1], b: [1, 0], c: [1, 2], d: [2, 0], e: [2, 2], f: [3, 1] }, nodes: [n('MatMul', ['x', 'W'], 'a'), n('Relu', ['a'], 'b'), n('MatMul', ['a', 'V'], 'c'), n('Relu', ['b'], 'd'), n('Relu', ['c'], 'e'), n('Add', ['d', 'e'], 'f')] };
const DIGITS = { known: ['x', 'W1', 'b1', 'W2', 'b2'], at: { h0: [0, 1], h1: [1, 1], h: [2, 1], y0: [3, 1], y: [4, 1] }, nodes: [n('MatMul', ['x', 'W1'], 'h0'), n('Add', ['h0', 'b1'], 'h1'), n('Relu', ['h1'], 'h'), n('MatMul', ['h', 'W2'], 'y0'), n('Add', ['y0', 'b2'], 'y')] };
const CYCLE = { known: ['x', 'W'], at: { a: [0, 1], b: [1, 1], c: [2, 1], d: [3, 1] }, nodes: [n('MatMul', ['x', 'W'], 'a'), n('Add', ['a', 'd'], 'b'), n('Relu', ['b'], 'c'), n('Relu', ['c'], 'd')] };
module.exports = { BRANCHES, DIGITS, CYCLE };
