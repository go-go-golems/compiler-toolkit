// v8c-09-alloc-count.ts — CTK-JS-015's scripts/01-alloc-count.ts, unchanged but for this line: the bytes a whole program allocates (compiled as `run --whole` does, emitted as Wasm with the bump
// pointer (global 0, `top`) exported, run with a semispace large enough that nothing collects; prints top at exit minus
// top before _start. Usage (from the repository root): node --conditions=ctk-source <this file> PROGRAM.js [PROFILE.json]
import { readFileSync } from 'node:fs';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { capture } from '../../../../../../apps/js/src/capture.ts';
import { importProgram } from '../../../../../../apps/js/src/program.ts';
import { translate } from '../../../../../../apps/js/src/translate.ts';
import { compileWhole } from '../../../../../../apps/js/src/whole.ts';
import { readProfile } from '../../../../../../apps/js/src/profile.ts';
import { jsImports, wasiHost, WasiExit } from '@go-go-golems/ctk-wasm/wasi';

const [file, prof] = process.argv.slice(2);
const cap = capture(file);
const program = importProgram(cap.listing, readFileSync(file, 'utf8'));
const { module } = translate(program);
const profile = prof ? readProfile(readFileSync(prof, 'utf8')) : undefined;
const p = compileWhole(module, { gc: { semispace: 768 << 20 }, profile });
const ir = p.ir.clone();
optimizeMid(ir);
const { module: wm } = emitModule(p.shell, ir);
wm.exports.push({ name: 'ctk_top', kind: 'global', index: 0 } as never);
const out: number[] = [];
const host = wasiHost({ write: (fd: number, b: number[]) => void (fd === 1 ? out.push(...b) : process.stderr.write(Buffer.from(b))) });
const W = (globalThis as any).WebAssembly;
const inst = new W.Instance(new W.Module(encode(wm)), { wasi_snapshot_preview1: jsImports(host) });
host.bindBytes(() => new Uint8Array(inst.exports.memory.buffer));
const top0 = inst.exports.ctk_top.value;
try {
  inst.exports._start();
} catch (e) {
  if (!(e instanceof WasiExit)) throw e;
}
const top1 = inst.exports.ctk_top.value;
console.log(`${file.split('/').pop()} ${prof ? 'profile' : 'no-profile'}: stdout ${JSON.stringify(Buffer.from(out).toString())} allocated ${top1 - top0} bytes`);
