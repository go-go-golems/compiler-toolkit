import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { buildNative, capture, compileWhole, importProgram, translate, readProfile } from '@go-go-golems/ctk-js';

const [out, pin, variant] = process.argv.slice(2);
const file = pin + '/react-ssr200.js';
const dir = out + '/native';
buildWasiHost(dir);
const cap = capture(file);
assert.equal(cap.stdout, readFileSync(pin + '/../../sources/react-ssr200.stdout', 'utf8'));
const { module, skipped } = translate(importProgram(cap.listing, readFileSync(file, 'utf8')));
assert.deepEqual(skipped, []);
const profile = readProfile(readFileSync(pin + '/react-ssr.json','utf8'));
const p = compileWhole(module, {profile, ssrEnumeration:'separate',
  ssrExperiments:['indexed','dispatch','output','scan','strings']});
assert.deepEqual([...p.rejected], []);
const so = out + '/react-ssr200.so';
buildNative(p, so, {dir});
writeFileSync(so + '.names.json', JSON.stringify(p.names));
writeFileSync(out + '/node.out', cap.stdout);
console.log(variant, cap.stdout.trim(), p.ssrSelections);
