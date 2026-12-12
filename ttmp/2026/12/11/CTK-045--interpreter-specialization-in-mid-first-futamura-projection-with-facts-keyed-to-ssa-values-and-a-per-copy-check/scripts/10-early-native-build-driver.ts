// CTK-045: the first native build driver (step 1), superseded by 01-build-native.ts; kept as it was run.
import { readFileSync } from 'node:fs';
import { compileProgram } from '@go-go-golems/ctk-c';
import { fileResolver } from '@go-go-golems/ctk-c/resolve';
import { wasiLibc } from '@go-go-golems/ctk-c/libc';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-wasm/run/native';
const [file, out, spec] = process.argv.slice(2);
const lib = wasiLibc();
const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { system: lib.include }), libc: lib, specialize: spec !== 'no' });
compileNative(r.program, out);
console.log(buildWasiHost());
