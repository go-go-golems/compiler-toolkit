// lib/runtime.js: everything that is needed to answer requests with an engine file. It requires no other file.
//#region head
const MAGIC = 'minirt15', FORMAT = 1, HEAD = 20;
const up = (n) => Math.ceil(n / 64) * 64;
class EngineError extends Error {}
const refuse = (why) => { throw new EngineError(why); };

// eight characters, the version of the format, the length of the
// header, a checksum of all that follows, then the header as JSON
function header(file, { check = true, newest = FORMAT } = {}) {
  const view = new DataView(file.buffer, file.byteOffset, file.length);
  const text = (from, to) =>
    new TextDecoder().decode(file.subarray(from, to));
  if (file.length < HEAD || text(0, 8) !== MAGIC)
    refuse('this is not an engine file');
  const format = view.getUint32(8, true), n = view.getUint32(12, true);
  if (format > newest)
    refuse(`format ${format}; this runtime knows up to ${newest}`);
  if (HEAD + n > file.length
    || (check && checksum(file) !== view.getUint32(16, true)))
    refuse('the file is damaged');
  return { ...JSON.parse(text(HEAD, HEAD + n)), start: up(HEAD + n) };
}
//#endregion
//#region checksum
// CRC-32 over everything after the first 20 bytes
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
function checksum(file) {
  let c = 0xffffffff;
  for (let i = HEAD; i < file.length; i++)
    c = (c >>> 8) ^ TABLE[(c ^ file[i]) & 255];
  return ~c >>> 0;
}
//#endregion
//#region device
// features that kernels may use, each with the smallest module that
// needs it. An engine for a machine without them is refused at once
const PROBES = {
  simd: [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0,
    10, 9, 1, 7, 0, 65, 0, 253, 15, 26, 11],
};
function checkDevice(needs) {
  for (const name of needs) {
    if (!PROBES[name]) refuse(`needs ${name}, which is unknown here`);
    if (!WebAssembly.validate(Uint8Array.from(PROBES[name])))
      refuse(`needs ${name}, which this machine does not have`);
  }
}
//#endregion
//#region open
// from the bytes of a file to an engine: check it, compile its
// kernels, put its weights into memory and let them be prepared
function open(file, { memory, at = 64, weights = null,
  ...how } = {}) {
  const head = header(file, how);
  checkDevice(head.needs);
  const part = ([from, n]) => {
    if (head.start + from + n > file.length) refuse('the file is cut off');
    return file.subarray(head.start + from, head.start + from + n);
  };
  const modules = head.kernels.map((k) =>
    new WebAssembly.Module(part(k)));
  memory ??= new WebAssembly.Memory({ initial: 1, maximum: 65536 });
  const engine = { head, memory, modules, weights: at,
    kernels: instantiate(modules, memory),
    next: at + up(head.weights) };       // where free memory begins
  prepare(engine, weights ?? part);
  return engine;
}
const instantiate = (modules, memory) => modules.map((m) =>
  new WebAssembly.Instance(m, { env: { memory } }).exports.kernel);
function reserve(memory, end) {
  const more = Math.ceil(end / 65536) - memory.buffer.byteLength / 65536;
  if (more > 0) memory.grow(more);
}
//#endregion
//#region prepare
// original weights go into free memory for a moment, and the kernels
// write the prepared ones to the place where they stay
function prepare(engine, source) {
  const { head, memory, next } = engine;
  reserve(memory, next + head.prepare.arena);
  for (const [from, n, to, name] of head.load) {
    const data = source([from, n], name);
    if (data?.length !== n) refuse(`no weights for ${name}`);
    new Uint8Array(memory.buffer).set(data, place(to, engine, next));
  }
  for (const call of bind(head.prepare.calls, engine, next)) call();
}
//#endregion
//#region context
// what one request at a time needs for itself: an arena, and the calls
// with its addresses. All contexts of an engine share the weights
function context(engine) {
  const { head, memory } = engine, arena = engine.next;
  engine.next += up(head.arena);
  reserve(memory, engine.next);
  const calls = bind(head.calls, engine, arena);
  const view = ({ at, numbers }) => new Float32Array(memory.buffer,
    place(at, engine, arena), numbers);
  return { arena, calls,
    run(x) {
      view(head.input).set(x);
      for (const call of calls) call();
      return view(head.output).slice();
    } };
}
//#endregion
//#region place
// 'w128' is byte 128 of the weights, 'a4096' byte 4,096 of the arena
function place(p, { weights, head }, arena) {
  const n = Number(p.slice(1)), inWeights = p[0] === 'w';
  const end = inWeights ? head.weights
    : Math.max(head.arena, head.prepare.arena);
  if (!(n >= 0 && n < end)) refuse(`address ${p} is outside`);
  return (inWeights ? weights : arena) + n;
}
//#endregion
//#region bind
const bind = (calls, engine, arena) => calls.map(([k, ...args]) => {
  const f = engine.kernels[k];
  const a = args.map((p) =>
    (typeof p === 'number' ? p : place(p, engine, arena)));
  return () => f(...a);
});
//#endregion
module.exports = { open, context, instantiate, reserve, header, checksum, checkDevice, prepare, bind, place, EngineError, MAGIC, FORMAT, HEAD, PROBES, up };
