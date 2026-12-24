// lib/onnx4.js: the reader of Chapter 2 with three additions that the second network needs: attributes, whole-number
// tensors, and Constant nodes. Everything else is lib/onnx.js.
const { fields } = require('book:lib/protobuf'), O = require('book:lib/onnx'), { tensor } = require('book:lib/tensor');
const text = (b) => new TextDecoder().decode(b), signed = (v) => (v > 2 ** 62 ? v - 2 ** 64 : v);
const { varint } = require('book:lib/protobuf');
const ints = (wire, value) => { if (wire === 0) return [signed(value)]; const out = []; for (let at = 0, v; at < value.length;) { [v, at] = varint(value, at); out.push(signed(v)); } return out; };
// a TensorProto of 64-bit whole numbers becomes a plain array; one of 32-bit floats is read as before
function readTensor(bytes) {
  let type, raw, name = '', shape = []; for (const f of fields(bytes)) { if (f.field === 1) shape.push(...ints(f.wire, f.value)); else if (f.field === 2) type = f.value; else if (f.field === 8) name = text(f.value); else if (f.field === 9) raw = f.value; }
  if (type !== 7) { if (!name) { const [, t] = O.readTensor(bytes); return ['', t]; } return O.readTensor(bytes); }
  const v = new DataView(raw.buffer, raw.byteOffset, raw.length); return [name, Array.from({ length: raw.length / 8 }, (_, i) => Number(v.getBigInt64(8 * i, true)))];
}
// field numbers of AttributeProto: 1 name, 2 float, 3 integer, 4 string, 5 tensor, 7 floats, 8 integers
function readAttribute(bytes) {
  const a = { list: [] }; let name; for (const f of fields(bytes)) { if (f.field === 1) name = text(f.value); else if (f.field === 2) a.one = new DataView(f.value.buffer, f.value.byteOffset, 4).getFloat32(0, true); else if (f.field === 3) a.one = signed(f.value); else if (f.field === 4) a.one = text(f.value); else if (f.field === 5) a.one = readTensor(f.value)[1]; else if (f.field === 8) a.list.push(...ints(f.wire, f.value)); }
  return [name, a.one ?? a.list];
}
function readModel(bytes) {
  const m = { opset: {} };
  for (const { field, value } of fields(bytes)) {
    if (field === 1) m.ir = value; else if (field === 2) m.producer = text(value); else if (field === 8) { const f = Object.fromEntries([...fields(value)].map((x) => [x.field, x.value])); m.opset[f[1] ? text(f[1]) : 'ai.onnx'] = f[2]; }
    else if (field === 7) {
      const g = m.graph = { nodes: [], weights: {}, lists: {}, inputs: [], outputs: [] };
      for (const { field: k, value: b } of fields(value)) {
        if (k === 1) { const n = O.readNode(b); n.attributes = Object.fromEntries([...fields(b)].filter((f) => f.field === 5).map((f) => readAttribute(f.value))); if (n.op === 'Constant') { const v = n.attributes.value; (Array.isArray(v) ? g.lists : g.weights)[n.outputs[0]] = v; } else g.nodes.push(n); }
        else if (k === 2) g.name = text(b); else if (k === 5) { const [name, t] = readTensor(b); (Array.isArray(t) ? g.lists : g.weights)[name] = t; }
        else if (k === 11 || k === 12) { const small = O.readGraph(Uint8Array.from([(k << 3) | 2, ...len(b.length), ...b])); (k === 11 ? g.inputs : g.outputs).push((k === 11 ? small.inputs : small.outputs)[0]); }
      }
    }
  }
  return m;
}
const len = (n) => { const o = []; while (n > 127) { o.push(n % 128 + 128); n = Math.floor(n / 128); } o.push(n); return o; };
module.exports = { readModel };
