import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { backends, emit, measure, plan, source, withSession } from './92-session.mjs';

const inner = Buffer.from(source('93-load-inner.lisp'));
const split = inner.indexOf(10)+1;
assert.equal(inner.subarray(0,split).toString(),'(incf *prefix*)\n');
let reference;
for (const backend of backends) await withSession(backend,async({s,h,call,load})=>{
  const dir = join(process.argv[2],backend+'-'+tk.checks());
  mkdirSync(dir);
  writeFileSync(join(dir,'outer.lisp'),source('93-load-outer.lisp'));
  writeFileSync(join(dir,'inner.lisp'),inner);
  load('93-load.lisp');
  const base = await measure(s);
  const files = nodeFiles(dir);
  let opened=0,closed=0,failures=0,reads=0,inject=false;
  const provider = {
    stat:files.stat.bind(files), entries:files.entries.bind(files),
    mkdir:files.mkdir.bind(files), rename:files.rename.bind(files), remove:files.remove.bind(files),
    close:files.close.bind(files),
    open(path,request) {
      const file = files.open(path,request);
      if (!file) return;
      ++opened;
      const interrupt = inject && path.join('/')==='inner.lisp';
      return {
        blockSize:file.blockSize, size:file.size.bind(file), finish:file.finish.bind(file),
        write:file.write.bind(file),
        read(at,bytes) {
          ++reads;
          if (!interrupt) return file.read(at,bytes);
          if (at<split) return file.read(at,bytes.subarray(0,split-at));
          assert.equal(at,split);
          h.collect();
          h.verify();
          ++failures;
          throw Error('injected read interruption');
        },
        close(abort) { file.close(abort); ++closed; },
      };
    },
  };
  let interrupted,success;
  try {
    s.files(provider);
    for (let i=0;i<plan.files;i++) for (inject of [true,false]) {
      const count = String(i+(inject ? 0 : 1)), cleanups = 2*i+(inject ? 1 : 2);
      const actual = call('REQUEST');
      assert.deepEqual(actual,[
        inject ? '(:INTERRUPTED "/inner.lisp")' : 'T',count,count,String(cleanups),
        '("/outer.lisp" "/outer.lisp" T T NIL)',inject ? 'NIL' : '("/inner.lisp" "/inner.lisp")',
        'NIL','NIL','T','T',
      ]);
      if (inject) interrupted ??= actual;
      else success = actual;
      assert.equal(opened,2*cleanups);
      assert.equal(closed,opened);
      assert.equal(failures,i+1);
      h.collect();
      h.verify();
      assert.deepEqual(s.describe().streams,{openFiles:0,pending:0});
    }
  } finally {
    s.files();
    provider.close();
  }
  const end = await measure(s);
  const result = {split,opened,closed,reads,failures,interrupted,success};
  emit('LOAD',backend,{...result,descriptors:[base.host.descriptors,end.host.descriptors],
    programs:[base.programs,end.programs],invocations:end.native.invocations-base.native.invocations});
  assert.equal(end.host.descriptors,base.host.descriptors);
  assert.equal(end.programs,base.programs);
  reference ??= result;
  assert.deepEqual(result,reference);
});
