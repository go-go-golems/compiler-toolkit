// lib/netlang.js: networks written as text, for the playgrounds. One line per value, in any order:
//   x = input [2, 3]          W = weight [3, 4]          h = matmul x W          ret h
// The result is a graph as an ONNX file would describe it, so that the book's compiler can read it.
const { size, tensor } = require('book:lib/tensor');
const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const OPS = { matmul: ['MatMul', 2], add: ['Add', 2], relu: ['Relu', 1], transpose: ['Transpose', 1] };
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
function randomTensor(shape, seed) { const r = seeded(seed); return tensor(shape, Float32Array.from({ length: size(shape) }, () => 4 * r() - 2)); }
class LineError extends Error { constructor(line, message) { super(message); this.line = line; } }
// named: tensors that a weight may be taken from, such as { 'digits.W1': … }
function parse(source, { seed = 1, named = {} } = {}) {
  const graph = { name: 'main', nodes: [], weights: {}, inputs: [], outputs: [] }, line = {}; let input = null, ret = null;
  source.split('\n').forEach((raw, i) => {
    const n = i + 1, bad = (m) => { throw new LineError(n, m); }; let s = raw.replace(/(\/\/|#).*$/, '').replace(/%/g, '').replace(/:\s*f32\s*\[[^\]]*\]\s*$/, '').trim(); if (!s || /^(fn\b|\})/.test(s)) return;
    const r = s.match(/^ret(?:urn)?\s+(\S+?);?$/); if (r) { if (ret) bad('a network returns one value, and there is a ret already'); ret = { name: r[1], n }; return; }
    const m = s.match(/^([\w./]+)\s*=\s*(\w+)\s*(.*?);?$/) || bad('expected something like  h = matmul x W  or  ret h'), [, name, what, rest] = m;
    if (line[name]) bad(`${name} is defined twice, here and in line ${line[name]}. In SSA form every name has one definition`); line[name] = n;
    if (what === 'input' || what === 'weight') {
      const ref = rest.match(/^([\w.]+\.\w+)$/); if (ref && what === 'weight') { graph.weights[name] = named[ref[1]] || bad(`there is no tensor ${ref[1]}. There are: ${Object.keys(named).join(', ')}`); return; }
      const d = rest.match(/^(?:f32)?\s*\[([\d\s,]+)\]\s*(?:=\s*(.*))?$/) || bad(`a shape should follow, as in  ${name} = ${what} [2, 3]`), shape = d[1].split(',').map((v) => parseInt(v, 10)); if (shape.some((v) => !(v > 0)) || shape.length > 2) bad('a shape is one or two numbers, each at least 1'); if (size(shape) > 1e6) bad('that is more than a million numbers');
      let t = randomTensor(shape, hash(name) + seed * 7919); if (d[2]) { const v = d[2].trim().split(/[\s,]+/).map(Number); if (v.some((x) => Number.isNaN(x))) bad('the values must be numbers'); if (v.length !== size(shape) && v.length !== 1) bad(`${size(shape)} values are needed for [${shape.join(', ')}], here are ${v.length}`); t = tensor(shape, Float32Array.from({ length: size(shape) }, (_, k) => v[k % v.length])); }
      if (what === 'weight') graph.weights[name] = t; else { if (input) bad('the runtime of Chapter 2 takes one input'); if (shape.length !== 2) bad('the input needs two dimensions, as in [1, 64]'); input = { name, shape, t }; } return;
    }
    const op = OPS[what] || bad(`no operation ${what}. There are: ${Object.keys(OPS).join(', ')}`), args = rest.replace(/^\(|\)$/g, '').split(/[\s,]+/).filter(Boolean); if (args.length !== op[1]) bad(`${what} takes ${op[1]} argument${op[1] > 1 ? 's' : ''}, here ${args.length === 1 ? 'is' : 'are'} ${args.length}`);
    graph.nodes.push({ op: op[0], inputs: args, outputs: [name], name, line: n });
  });
  if (!input) throw new LineError(null, 'a network needs an input, as in  x = input [2, 3]'); if (!graph.nodes.length) throw new LineError(null, 'a network needs at least one operation'); if (!ret) throw new LineError(null, 'the last line should say what the network returns, as in  ret y');
  for (const nd of graph.nodes) for (const a of nd.inputs) if (!line[a]) throw new LineError(nd.line, `${a} is not defined anywhere`); if (!line[ret.name]) throw new LineError(ret.n, `${ret.name} is not defined anywhere`);
  if (!graph.nodes.some((x) => x.outputs[0] === ret.name)) throw new LineError(ret.n, 'the result must be computed by an operation');
  graph.inputs.push({ name: input.name, shape: input.shape }); graph.outputs.push({ name: ret.name, shape: null }); return { graph, line, x: input.t };
}
// an IR function as text that parse() reads
function textOf(fn, types) { const name = (v) => v.ref.replace('%', '').replace(/^(\d)/, 'v$1'), sh = (v) => `[${types.get(v).join(', ')}]`; return [...fn.params.map((p) => `${name(p)} = input ${sh(p)}`), ...fn.values().map((v) => (v.is('ret') ? `ret ${name(v.arg(0))}` : v.is('weight') ? `${name(v)} = weight ${sh(v)}` : `${name(v)} = ${v.kind} ${v.args.map(name).join(' ')}`))].join('\n'); }
module.exports = { parse, textOf, randomTensor, LineError, OPS };
