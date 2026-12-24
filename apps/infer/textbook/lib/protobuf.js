// lib/protobuf.js: reading protocol buffer messages, as much as an ONNX file needs.
//#region varint
// one variable-length integer: returns [value, position after it]
function varint(bytes, at) {
  const start = at;
  let value = 0, scale = 1;
  while (at < bytes.length && at < start + 10) {
    const b = bytes[at++];
    value += (b & 127) * scale;        // seven bits, lowest first
    if (b < 128) return [value, at];   // top bit clear: last byte
    scale *= 128;
  }
  throw new Error(`the number at byte ${start} has no last byte`);
}
//#endregion
//#region fields
// the fields of one message, in the order they are stored
function* fields(bytes, at = 0, end = bytes.length) {
  while (at < end) {
    const start = at;
    let tag, value, n;
    [tag, at] = varint(bytes, at);
    const field = tag >> 3, wire = tag & 7;
    if (wire === 0) [value, at] = varint(bytes, at);
    else {
      if (wire === 2) [n, at] = varint(bytes, at);
      else if (wire === 5) n = 4;
      else if (wire === 1) n = 8;
      else throw new Error(`wire type ${wire} at byte ${start}`);
      value = bytes.subarray(at, at += n);
    }
    if (at > end) throw new Error(`the field at byte ${start} is cut off`);
    yield { field, wire, value, start, end: at };
  }
}
//#endregion
module.exports = { varint, fields };
