import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate, compileWhole } from '@go-go-golems/ctk-js';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';

export function buildCompiler(work) {
  const source = readFileSync(join(work,'compiler.js'),'utf8');
  const {record, bodies} = JSON.parse(readFileSync(join(work,'training.json')));
  assert.equal(createHash('sha256').update(source).digest('hex'),record.sha256);
  const {program} = compileSource(source);
  const {module, skipped} = translate(program, new Set(bodies));
  assert.deepEqual(skipped, []);
  console.log('Lowering selected compiler bodies', module.fns.length);
  // Default growth stranded old spaces and failed copying into a 128 MiB region.
  // Give each space half the usual 1 GiB heap budget from the start.
  record.semispaceBytes = 512 * 1024 * 1024;
  const p = compileWhole(module, {ics:false, gc:{semispace:record.semispaceBytes}});
  writeFileSync(join(work,'names.json'),JSON.stringify(Object.fromEntries(p.shell.names)));
  assert.deepEqual([...p.rejected], []);
  assert.equal(p.compiled.length, record.selected);
  console.log('Linking',p.compiled.length);
  buildWasiHost(work);
  compileToSo({module:p.shell,ir:p.ir},join(work,'compiler.so'),work,{opt:false,importsThrow:false});
  record.buildPeakKiB = process.resourceUsage().maxRSS;
  console.log('Builder peak KiB',record.buildPeakKiB);
  writeFileSync(join(work,'build.json'),JSON.stringify(record));
}
