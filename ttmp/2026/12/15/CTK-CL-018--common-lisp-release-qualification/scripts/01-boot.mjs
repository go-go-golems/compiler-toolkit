import assert from 'node:assert/strict';
import { Session, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { filesystem } from './01-archive.mjs';

const active = new Session();
try {
  const show = printer(active.world);
  assert.deepEqual(active.evaluate('(values 17 nil)').map(word=>show.print(word)),['17','NIL']);
  active.use(native(nativeWindow));
  active.evaluate('(defun next (n) (1+ n))');
  const before = active.describe().native.invocations;
  const answer = active.evaluate('(next 41)');
  assert.equal(show.print(answer[0]),'42');
  assert(active.describe().native.invocations > before);
  const data = active.image().entry('COMMON-LISP-USER','NEXT').save();
  const resumed = restore(data);
  try {
    const [word] = resumed.start(resumed.world.heap.integer(41n));
    assert.equal(printer(resumed.world).print(word),'42');
  } finally { resumed.close(); }
  console.log('GUIDE',process.version,process.arch,42,data.length);
} finally { active.close(); }

const files = filesystem(process.argv[2]);
const s = new Session().files(files).readEval();
try {
  let last;
  s.observe(e=>{ last=e.operator; });
  s.onCompile(e=>console.log('COMPILE',e.input,e.output));
  s.debug(stop=>{
    console.log('STOP',stop.describe().type,last,JSON.stringify(stop.frames().describe().slice(0,6).map(({name,file,start,end})=>[name,file,start,end])));
  });
  s.evaluate('(setf *default-pathname-defaults* #p"/")');
  s.evaluate('(load "gclload1.lsp")');
  console.log('BOOT',s.describe().programs,s.describe().heap.usedWords);
  s.evaluate('(in-package :cl-test)');
  const [count] = s.evaluate('(length (cdr rt::*entries*))');
  console.log('BEFORE',s.world.heap.integerValue(count).toString());
  s.evaluate('(load "gclload2.lsp")');
  const [size] = s.evaluate('(length (cdr rt::*entries*))');
  console.log('REGISTERED',s.world.heap.integerValue(size).toString());
} finally { s.close(); files.close(); }
