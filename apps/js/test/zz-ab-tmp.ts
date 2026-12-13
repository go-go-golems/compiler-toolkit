import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-run/native';
import { prepareWhole, capture, compileWhole, importProgram, readProfile, translate } from '@go-go-golems/ctk-js';
import { NATIVE_DIR } from '@go-go-golems/ctk-run/instance';
const [file, prof, out] = process.argv.slice(2);
console.log('capturing', file);
const cap = capture(file!, { timeout: 600_000 });
console.log('captured');
const { module } = translate(importProgram(cap.listing, readFileSync(file!, 'utf8')));
const profile = readProfile(readFileSync(prof!, 'utf8'));
const host = buildWasiHost(NATIVE_DIR);
for (const osr of [false, true]) {
  const so = `${out}-${osr ? 'osr' : 'no-osr'}.so`;
  compileNative(prepareWhole(compileWhole(module, { profile, osr })), so, NATIVE_DIR);
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    const r = spawnSync(host, [so, 'program'], { encoding: 'utf8' });
    console.log(`osr ${osr}: run ${Math.round(performance.now() - t0)} ms, ${r.stdout === cap.stdout ? 'same' : 'DIFFERENT'}`);
  }
}
