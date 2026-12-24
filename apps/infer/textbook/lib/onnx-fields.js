// lib/onnx-fields.js: every field of an ONNX file in storage order, with its name, nesting and position. For the figures
// and the byte sketch; the reader itself (lib/onnx.js) needs none of it.
const { fields } = require('book:lib/protobuf');
const SCHEMA = { ModelProto: { 1: 'ir_version', 2: 'producer_name', 3: 'producer_version', 7: 'graph:GraphProto', 8: 'opset_import:OperatorSetIdProto' }, OperatorSetIdProto: { 1: 'domain', 2: 'version' },
  GraphProto: { 1: 'node:NodeProto', 2: 'name', 5: 'initializer:TensorProto', 11: 'input:ValueInfoProto', 12: 'output:ValueInfoProto' }, NodeProto: { 1: 'input', 2: 'output', 3: 'name', 4: 'op_type', 5: 'attribute' },
  TensorProto: { 1: 'dims', 2: 'data_type', 8: 'name', 9: 'raw_data' }, ValueInfoProto: { 1: 'name', 2: 'type:TypeProto' }, TypeProto: { 1: 'tensor_type:Tensor' }, Tensor: { 1: 'elem_type', 2: 'shape:TensorShapeProto' }, TensorShapeProto: { 1: 'dim:Dimension' }, Dimension: { 1: 'dim_value', 2: 'dim_param' } };
function walk(bytes, message = 'ModelProto', base = 0, path = [], out = []) {
  for (const f of fields(bytes)) {
    const [name, sub] = (SCHEMA[message][f.field] || `field ${f.field}`).split(':'), body = f.wire === 0 ? null : f.value, from = base + f.end - (body ? body.length : 0);
    const value = f.wire === 0 ? f.value : sub ? sub : name === 'raw_data' ? `${body.length} bytes of floats` : JSON.stringify(new TextDecoder().decode(body));
    out.push({ start: base + f.start, body: from, end: base + f.end, field: f.field, wire: f.wire, name, message, sub: !!sub, value, path: [...path, name], depth: path.length });
    if (sub) walk(body, sub, from, [...path, name], out);
  }
  return out;
}
module.exports = { walk };
