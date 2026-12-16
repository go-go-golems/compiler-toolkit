import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs';
import { fixtureFiles, fixtureSession, prepare, compare } from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/32-vm.mjs';

const args = process.argv.slice(2);
const { previous, read } = registry(args);
const chapter = 'system-construction';
const builders = ['compile-file','load-file','with-compilation-unit','features','modules']
  .map(file => chapter+'/'+file+'.lsp');
const dates = 'files/file-write-date.lsp';
const ids = [...previous].filter(([, r]) => r.chapter === chapter || r.file === dates);
const files = [...new Set(ids.map(([,r])=>r.file))];
assert.deepEqual(files,[dates,...builders]);
const omitted = ['LOAD-PATHNAME.1','LOAD-TRUENAME.1'];
assert.deepEqual(ids.filter(([,r])=>r.state==='omitted-by-doit').map(([id])=>id),omitted);
assert.deepEqual(files.map(file => ids.filter(([,r])=>r.file===file).length), [10,26,27,7,4,13]);
const approved = new Set(ids.filter(([,r])=>r.state==='pending').map(([id])=>id));
assert.equal(approved.size,85);
const inputs = read(approved, {
  driver:resolve(args[4]), mode:'review', sandbox:true,
  extraSources:[...fixtureFiles,...files],
});
const entries = [];
for (const [id,file,raw,,,checked] of inputs.rows) {
  if (omitted.includes(id)) {
    assert(!checked);
    entries.push({id,site:file,expected:['NIL'],history:'omitted-by-doit'});
    continue;
  }
  if (!approved.has(id)) { assert(!checked,id); continue; }
  assert(raw && file === previous.get(id).file,id);
  const [status,...expected] = checked.split('\t')[0].split(' ');
  if (status !== 'checked') {
    // SBCL 2.2.9 and the pinned RT suite disagree on the style warning
    // indicator. Accept only this observation or a full RT comparison.
    assert.equal(id,'COMPILE-FILE.2');
    assert.equal(checked,'reference-error T NIL\tSIMPLE-ERROR SBCL mismatch COMPILE-FILE.2\tobserved (T,(T,(T,(T,(NIL,(T,(T,(T,NIL)))))))) NIL');
    console.log('REFERENCE',id,checked.replace(/\s+/g,' '));
  }
  entries.push({id,chapter:previous.get(id).chapter,site:file,expected,history:status});
}
assert.deepEqual(entries.map(e=>e.id),ids.map(([id])=>id));
console.log('chapter',entries.length,'reference',entries.filter(e=>e.history==='checked').length);
for (const mode of ['vm','native']) {
  const s = fixtureSession(Object.fromEntries([...inputs.fileset].map(([name, bytes]) => [name,Uint8Array.from(bytes)])));
  try {
    const load = prepare(s,inputs);
    load('auxiliary/ansi-aux.lsp',[340,343],[1029,1068]);
    s.evaluate('(setf (logical-pathname-translations "CLTEST") (quote (("**;*.*.*" "/**/*.*"))))');
    for (const file of files) load(file);
    s.readEval();
    if (mode === 'native') s.use(native(nativeWindow));
    console.log('BEGIN',mode);
    compare(s,chapter,entries,[]);
    const {native:stats} = s.describe();
    console.log('END',mode,stats.invocations);
    assert.equal(stats.invocations > 0,mode==='native');
  } finally { s.close(); }
}
