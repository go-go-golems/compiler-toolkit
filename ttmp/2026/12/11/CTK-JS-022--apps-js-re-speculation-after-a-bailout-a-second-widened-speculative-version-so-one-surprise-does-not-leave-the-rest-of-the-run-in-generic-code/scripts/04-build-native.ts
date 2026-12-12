// 04-build-native.ts — CTK-JS-022: a program compiled whole with a profile, natively, with and without OSR versions:
// OUT-osr.so and OUT-no-osr.so (and the WASI host in DIR/native).
//   node --conditions=ctk-source scripts/04-build-native.ts PROGRAM.js PROFILE.json OUT DIR
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { buildNative, capture, compileWhole, importProgram, readProfile, translate } from '@go-go-golems/ctk-js';
const [file, prof, out, dir] = process.argv.slice(2);
const cap = capture(file!, { timeout: 600_000 });
const { module } = translate(importProgram(cap.listing, readFileSync(file!, 'utf8')));
const profile = readProfile(readFileSync(prof!, 'utf8'));
buildWasiHost(join(dir!, 'native'));
for (const osr of [false, true]) buildNative(compileWhole(module, { profile, osr }), `${out}-${osr ? 'osr' : 'no-osr'}.so`, { dir: join(dir!, 'native') });
