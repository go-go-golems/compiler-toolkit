// wasm-run.mjs — the `ours-wasm` build of a JS workload (../js.ts): `node --no-warnings wasm-run.mjs PROGRAM.wasm` runs
// the whole program's module (a WASI command) on node's WebAssembly engine, with node's WASI (node:wasi). On standard
// error `run_ns <ns>`: the time of the module's compilation, instantiation and run, without node's own startup.
import { readFileSync } from 'node:fs';
import { WASI } from 'node:wasi';

const bytes = readFileSync(process.argv[2]);
const t0 = process.hrtime.bigint();
const wasi = new WASI({ version: 'preview1', args: ['program'], env: {}, returnOnExit: true });
const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), wasi.getImportObject());
const code = wasi.start(instance);
process.stderr.write(`run_ns ${process.hrtime.bigint() - t0}\n`);
process.exitCode = code;
