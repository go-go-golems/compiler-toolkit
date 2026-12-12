// t2-02-build-native.ts (CTK-JS-017 v8c-07-build-native.ts, carried into this ticket: origin/main lacks it) OUT_DIR PROGRAM.js PROFILE.json — the profiled native build of one program, as tools/bench-js's
// ours-pgo builds it (compileWhole with the profile, tierUpOnEntry off; buildNative: mid's optimizer, the backend, cc),
// into OUT_DIR/<program>.so (and <program>.so.names.json, the names of its functions by index), and the WASI host into OUT_DIR/native/ctkc-wasi. For t2-01-counts.sh.
//   node --conditions=ctk-source --stack-size=4000 t2-02-build-native.ts OUT_DIR sched-1000000.js sched.prof.json
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { buildNative, capture, compileWhole, importProgram, readProfile, translate } from '@go-go-golems/ctk-js';


const [out, file, prof] = process.argv.slice(2);
const host = buildWasiHost(join(out!, 'native'));
const c = capture(file!, { timeout: 600000 });
const { module } = translate(importProgram(c.listing, readFileSync(file!, 'utf8')));
const p = compileWhole(module, { profile: readProfile(readFileSync(prof!, 'utf8')) });
if (p.rejected.size) throw new Error(`refused: ${[...p.rejected.keys()].join(', ')}`);
const so = join(out!, `${basename(file!, '.js')}.so`);
buildNative(p, so, { dir: join(out!, 'native') });
// the module's function names by index: the native symbols are __ctkw_f<index> (callgrind's function names)
writeFileSync(`${so}.names.json`, JSON.stringify(p.names));
console.log(`${so} (host ${host}); node printed ${c.stdout.trim()}`);
