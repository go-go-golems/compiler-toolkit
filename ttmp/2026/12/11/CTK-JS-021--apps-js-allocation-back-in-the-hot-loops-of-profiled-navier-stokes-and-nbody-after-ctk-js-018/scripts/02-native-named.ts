// 02-native-named.ts (run as 01-gcwasm.ts) LISTING JS PROFILE OUT.so [OPTS_JSON]: compile as ours-pgo (native) with extra compileWhole options; writes OUT.so.names.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { buildNative, compileWhole, importProgram, readProfile, translate } from '@go-go-golems/ctk-js';
const [listing, js, prof, out, opts] = process.argv.slice(2);
buildWasiHost(join(dirname(out!), 'native'));
const { module } = translate(importProgram(readFileSync(listing!, 'latin1'), readFileSync(js!, 'utf8')));
const p = compileWhole(module, { profile: readProfile(readFileSync(prof!, 'utf8')), ...(opts ? JSON.parse(opts) : {}) });
buildNative(p, out!, { dir: join(dirname(out!), 'native') });
writeFileSync(`${out}.names.json`, JSON.stringify(p.names));
