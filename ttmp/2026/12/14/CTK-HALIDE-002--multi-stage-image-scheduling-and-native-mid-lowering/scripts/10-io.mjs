// Run at the repository root with node --conditions=ctk-source.
// Inspect the generated transfer loops without a dependency on image lowering.
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { emitIO, importIO, IO_BYTES } from '../../../../../../apps/halide/src/io.ts';
const m = mid.program({ mems: [{ limits: { min: 1 } }] });
const io = importIO(m);
const filter = m.declare('filter', [], []);
m.define(filter, b => b.ret());
// A byte in, a byte out. The filter body leaves that byte untouched.
emitIO(m, io, filter, {input: IO_BYTES, inputBytes: 1, output: IO_BYTES, outputBytes: 1});
const p = m.finish();
p.ir.apply(verifyMid);
console.log(p.names, p.module.exports);
console.log(p.ir.fns.map(fn => [fn.name, fn.values().length]));
