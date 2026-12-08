// 21-board-wasi.ts — CTK-008 C3: ctk-c's WASI commands on the ESP32-P4. Each program is compiled by ctk-c with its C
// library (hosted), then by the RV32 backend (compileRv32Image) to a code image, run by the firmware's runtime with its
// WASI functions (apps/wasm/p4/host/wasi.ts, wasmrt.c `w wasi`), and its stdout, stderr and exit code are compared with
// what the other engines are checked against:
//   test/libc/NAME.c       NAME.expected (gcc + glibc's output; arguments from NAME.args, stdin from NAME.stdin)
//   --emu                  also runs each image on the RV32 emulator (apps/c/src/rv32emu.ts) and compares the board with it
// Needs the board lease and the engines firmware with the WASI section (C3) flashed. One process on the port.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--emu] [--out FILE.json] [names…]

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runRv32Emu } from '../../../../../../apps/c/src/rv32emu.ts';
import { formatRun, testArgs, testStdin } from '../../../../../../apps/c/test/libc-format.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { Port } from '../../../../../../apps/wasm/p4/host/serial.ts';
import { runWasiOnBoard } from '../../../../../../apps/wasm/p4/host/wasi.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const outFile = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : '';
const names = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out');
const emu = argv.includes('--emu');
const dir = join(repo, 'apps/c/test/libc');
const files = readdirSync(dir).filter(f => f.endsWith('.c') && (!names.length || names.some(n => f.startsWith(n)))).sort();

const port = new Port();
const rows: Record<string, unknown>[] = [];
let bad = 0;
try {
  const ready = port.waitReady();
  console.error(ready.find(l => l.includes('firmware')) ?? ready[0]);
  for (const f of files) {
    const file = join(dir, f);
    const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { hosted: true }), libc: libcSources() });
    const img = compileRv32Image(r.bytes);
    const imports = img.meta.imports.map(i => ({ module: i.module, name: i.name, kind: i.kind }));
    const args = testArgs(file);
    const stdin = testStdin(file);
    const res = runWasiOnBoard(port, img.image, imports, args, { stdin });
    const got = formatRun(res.stdout, res.stderr, res.code);
    const expected = readFileSync(file.replace(/\.c$/, '.expected'), 'latin1');
    const ok = got === expected;
    let emuSame: boolean | undefined;
    if (emu) {
      const e = runRv32Emu(r.bytes, { args, stdin });
      emuSame = formatRun(e.stdout, e.stderr, e.code) === got;
    }
    if (!ok || emuSame === false) bad++;
    const row = { name: f, ok, emu_same: emuSame, code: res.code, trap: res.trap, image_bytes: img.image.length, code_bytes: img.assembled.bytes.length, upload_ms: res.uploadMs, run_ms: res.runMs, instantiate_us: res.instantiateUs, stdout_bytes: res.stdout.length };
    rows.push(row);
    if (!ok) {
      const a = got.split('\n'),
        b = expected.split('\n');
      let k = 0;
      while (k < a.length && k < b.length && a[k] === b[k]) k++;
      console.log(`${f.padEnd(14)} DIFF line ${k + 1}: got ${JSON.stringify(a[k])}, expected ${JSON.stringify(b[k])}`);
    } else console.log(`${f.padEnd(14)} ok   exit ${res.code}, ${res.stdout.length} bytes out, image ${img.image.length} bytes (upload ${res.uploadMs} ms), run ${res.runMs} ms${emu ? `, emulator ${emuSame ? 'same' : 'DIFFERENT'}` : ''}`);
  }
} finally {
  port.close();
}
console.log(`${files.length - bad}/${files.length} programs as expected on the board`);
if (outFile) writeFileSync(outFile, `${JSON.stringify({ rows, transcript_lines: port.transcript.length }, null, 1)}\n`);
process.exitCode = bad ? 1 : 0;
