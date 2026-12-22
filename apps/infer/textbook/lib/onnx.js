// lib/onnx.js: an ONNX file as plain objects. Field numbers are those of onnx.proto.
const { fields, varint } = require('book:lib/protobuf');
const { tensor } = require('book:lib/tensor');
const text = (b) => new TextDecoder().decode(b);
// a repeated integer field may be stored one per field, or packed into one
const ints = (wire, value) => { if (wire === 0) return [value]; const out = []; for (let at = 0, v; at < value.length;) { [v, at] = varint(value, at); out.push(v); } return out; };
//#region readTensor
function readTensor(bytes) {               // a TensorProto
  const t = { shape: [] };
  for (const { field, wire, value } of fields(bytes)) {
    if (field === 1) t.shape.push(...ints(wire, value));
    else if (field === 2) t.type = value;
    else if (field === 8) t.name = text(value);
    else if (field === 9) t.raw = value;   // the elements' bytes
  }
  if (t.type !== 1 || !t.raw)
    throw new Error(`${t.name}: only f32 in raw_data is supported`);
  const data = new Float32Array(t.raw.slice().buffer);
  return [t.name, tensor(t.shape, data)];
}
//#endregion
//#region readNode
function readNode(bytes) {                 // a NodeProto
  const n = { inputs: [], outputs: [], attributes: 0 };
  for (const { field, value } of fields(bytes)) {
    if (field === 1) n.inputs.push(text(value));
    else if (field === 2) n.outputs.push(text(value));
    else if (field === 3) n.name = text(value);
    else if (field === 4) n.op = text(value);
    else if (field === 5) n.attributes++;
  }
  return n;
}
//#endregion
// ValueInfoProto: a name, and a type that holds a tensor type that holds a shape that holds dimensions
function readValueInfo(bytes) {
  const v = { shape: [] };
  for (const f of fields(bytes)) {
    if (f.field === 1) v.name = text(f.value);
    else if (f.field === 2) for (const t of fields(f.value)) if (t.field === 1) for (const e of fields(t.value))
      if (e.field === 1) v.type = e.value;
      else if (e.field === 2) for (const d of fields(e.value)) for (const x of fields(d.value)) v.shape.push(x.field === 1 ? x.value : text(x.value));
  }
  return v;
}
//#region readGraph
function readGraph(bytes) {                // a GraphProto
  const g = { nodes: [], weights: {}, inputs: [], outputs: [] };
  for (const { field, value } of fields(bytes)) {
    if (field === 1) g.nodes.push(readNode(value));
    else if (field === 2) g.name = text(value);
    else if (field === 5) {
      const [name, t] = readTensor(value);
      g.weights[name] = t;
    }
    else if (field === 11) g.inputs.push(readValueInfo(value));
    else if (field === 12) g.outputs.push(readValueInfo(value));
  }
  return g;
}
//#endregion
//#region readModel
function readModel(bytes) {                // a ModelProto
  const m = { opset: {} };
  for (const { field, value } of fields(bytes)) {
    if (field === 1) m.ir = value;
    else if (field === 2) m.producer = text(value);
    else if (field === 7) m.graph = readGraph(value);
    else if (field === 8) {
      const f = Object.fromEntries([...fields(value)].map((x) => [x.field, x.value]));
      m.opset[f[1] ? text(f[1]) : 'ai.onnx'] = f[2];
    }
  }
  return m;
}
//#endregion
module.exports = { readModel, readGraph, readNode, readTensor };
