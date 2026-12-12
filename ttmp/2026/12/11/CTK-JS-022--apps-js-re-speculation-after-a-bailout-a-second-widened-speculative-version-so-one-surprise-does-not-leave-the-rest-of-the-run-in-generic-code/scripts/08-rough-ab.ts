// 08-rough-ab.ts — CTK-JS-022 diary step 3: a rough laptop look (not a timing) at one workload's native run with and
// without OSR versions: its capture compiled whole with the profile both ways, each .so run twice. Run from apps/js
// (it imports ../src/native.ts):
//   cp …/scripts/08-rough-ab.ts test/zz-ab-tmp.ts && node --conditions=ctk-source --max-old-space-size=8192 \
//     test/zz-ab-tmp.ts PROGRAM.js PROFILE.json OUT && rm test/zz-ab-tmp.ts
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { buildNative, capture, compileWhole, importProgram, readProfile, translate } from '@go-go-golems/ctk-js';
import { NATIVE_DIR } from '../src/native.ts';
const [file, prof, out] = process.argv.slice(2);
const cap = capture(file!, { timeout: 600_000 });
const { module } = translate(importProgram(cap.listing, readFileSync(file!, 'utf8')));
const profile = readProfile(readFileSync(prof!, 'utf8'));
const host = buildWasiHost(NATIVE_DIR);
for (const osr of [false, true]) {
  const so = `${out}-${osr ? 'osr' : 'no-osr'}.so`;
  buildNative(compileWhole(module, { profile, osr }), so);
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    const r = spawnSync(host, [so, 'program'], { encoding: 'utf8' });
    console.log(`osr ${osr}: run ${Math.round(performance.now() - t0)} ms, ${r.stdout === cap.stdout ? 'same' : 'DIFFERENT'}`);
  }
}
