// wasm-run.mjs — the `ours-wasm` build of a JS workload (../js.ts): `node wasm-run.mjs PROGRAM.wasm` runs the whole
// program's module (a WASI command) on node's WebAssembly engine. On standard error `run_ns <ns>`: the time of the
// module's compilation, instantiation and run, without node's own startup; `gc <n>`: the collections the run made (the
// module's exported gc_count, CTK-JS-016).
//
// A whole program imports two WASI functions (apps/js's whole.ts), fd_write and clock_time_get (Date, since CTK-JS-004),
// so they are here, in JavaScript, reading the memory afresh at each call. Not node:wasi: under node 22.23.5, pinned to one CPU as timed runs are, node:wasi
// crashed the process (SIGSEGV) in about a third of the runs of a module whose memory grows (on x86-64 and AArch64);
// with `--single-threaded-gc`, or with this fd_write, never (CTK-JS-008's diary, step 3).
import { readFileSync, writeSync } from 'node:fs';

const bytes = readFileSync(process.argv[2]);
const t0 = process.hrtime.bigint();
let memory;
/** fd_write(fd, iovs, iovs_len, nwritten): errno */
function fd_write(fd, iovs, count, nwritten) {
  if (fd !== 1 && fd !== 2) return 8; // EBADF
  const view = new DataView(memory.buffer);
  let total = 0;
  for (let i = 0; i < count; i++) {
    const at = view.getUint32(iovs + 8 * i, true);
    const length = view.getUint32(iovs + 8 * i + 4, true);
    writeSync(fd, new Uint8Array(memory.buffer, at, length));
    total += length;
  }
  view.setUint32(nwritten, total, true);
  return 0;
}
/** clock_time_get(id, precision, time): errno; the realtime clock (0) from Date.now, the others from hrtime */
function clock_time_get(id, _precision, time) {
  const ns = id === 0 ? BigInt(Date.now()) * 1000000n : process.hrtime.bigint();
  new DataView(memory.buffer).setBigUint64(time, ns, true);
  return 0;
}
const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { wasi_snapshot_preview1: { fd_write, clock_time_get } });
memory = instance.exports.memory;
instance.exports._start();
process.stderr.write(`run_ns ${process.hrtime.bigint() - t0}\n`);
if (instance.exports.gc_count) process.stderr.write(`gc ${instance.exports.gc_count.value}\n`);
