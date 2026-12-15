// Same fixture, native preparation and output checks as apps/js/src/engines.ts.
// Separate the native child from all compilation and linking work.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { NATIVE_DIR } from '@go-go-golems/ctk-run/instance';
import { outputText } from '@go-go-golems/ctk-run/wasi';
import { translate, importProgram } from '../../../../../../apps/js/src/index.ts';
import { prepareWhole } from '../../../../../../apps/js/src/engines.ts';
import { compileWhole } from '../../../../../../apps/js/src/whole/link.ts';
import { fixture } from '../../../../../../apps/js/test/corpus.ts';

const c = fixture('strfast.js');
const work = mkdtempSync(join(tmpdir(),'ctk-arch-gc-'));
try {
  for (const verify of process.argv[3] === 'reverse' ? [false,true] : [true,false]) {
    const start = performance.now();
    const { module } = translate(importProgram(c.listing,c.source));
    const stressed = compileWhole(module,{gc:{interval:1,verify}});
    const lowered = performance.now();
    const program = prepareWhole(stressed);
    const optimized = performance.now();
    mkdirSync(NATIVE_DIR,{recursive:true});
    const host = buildWasiHost(NATIVE_DIR);
    const so = join(work,verify ? 'checked.so' : 'unchecked.so');
    compileNative(program,so,NATIVE_DIR);
    const built = performance.now();
    const r = runNative(host,so,['program'],{timeout:1_200_000});
    const end = performance.now();
    const {stdout,stderr} = outputText(r,'utf8');
    assert(!r.signal);
    assert.equal(r.code,0);
    assert.equal(stderr,'');
    assert.equal(stdout,c.stdout);
    console.log(JSON.stringify({commit:process.argv[2],interval:1,verify,stdoutBytes:Buffer.byteLength(stdout),
      frontendMs:lowered-start,midMs:optimized-lowered,nativeBuildMs:built-optimized,childMs:end-built}));
  }
} finally { rmSync(work,{recursive:true,force:true}); }
