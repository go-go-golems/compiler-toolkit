// Cross-process and cross-ISA application image exercise. No file system,
// executable code or process-local pointers are embedded in the saved world.
import { imageFormat } from '../../../../../../apps/common-lisp/src/world/image.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Heap, Session, World, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { unframe, artifactBytes } from '../../../../../../apps/common-lisp/src/world/artifact.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const path = file => new URL(file,import.meta.url);
const show = (s, values) => {
  const p = printer(s.world);
  return values.map(word => p.print(word));
};
function state(mode) {
  let calls = 0;
  function setup(s) {
    if (mode === 'native') s.use(native(nativeWindow));
    const w = s.world;
    s.platform().install(w.intern('NOTICE'), 0, () => [w.heap.integer(BigInt(++calls))]);
  }
  return { setup, count: () => calls };
}
function produce(mode) {
  const env = state(mode), s = new Session();
  try {
    env.setup(s);
    for (const file of ['package','ops','reader']) {
      const source = readFileSync(path('sample/'+file+'.lisp'),'utf8');
      s.load(s.compile(source,file+'.lisp'));
    }
    s.evaluate(`(defvar *observed* (notice))
      (defclass counter () ((hits :initform 10 :accessor hits)))
      (defvar *counter* (make-instance 'counter))
      (defvar *wire* (make-array 4 :element-type '(unsigned-byte 8)
                                :initial-contents '(0 1 254 255)))
      (defvar *alias* (make-array 2 :element-type '(unsigned-byte 8)
                                   :displaced-to *wire* :displaced-index-offset 2))
      (defmethod hit ((x counter)) (incf (hits x)))
      (defun historical () :earlier)
      (defvar *old* #'historical)
      (defun historical () :later)
      (defvar *seen* (make-hash-table :test 'eq))
      (setf (gethash *counter* *seen*) *old*)`);
    const results = show(s,s.evaluate('(values (sample:next) (sample:next) (hit *counter*))'));
    assert.deepEqual(results, ['41','42','11']);
    const image = s.image().entry('SAMPLE','NEXT');
    const bytes = image.save();
    assert.equal(env.count(),1);
    const [objects] = unframe(imageFormat, bytes);
    console.log('producer', JSON.stringify({mode,arch:process.arch, bytes:bytes.length, sha:sha(bytes),
      objects:objects.length, procedureCalls:env.count(), results, native:s.describe().native}));
    if (mode === 'native') assert(s.describe().native.invocations > 0);
    return bytes;
  } finally { s.close(); }
}
function consume(mode, bytes) {
  const env = state(mode);
  const world = new World(new Heap({ stress: mode === 'stress', verify: true }));
  const s = restore(bytes, env.setup, undefined, world);
  try {
    const { native: linked, library } = s.describe();
    assert(library.length && library.every(row => row.units > 0));
    assert.equal(env.count(), 0);
    assert.equal(linked.invocations, 0);
    assert.equal(linked.linked > 0,mode === 'native');
    assert.deepEqual(show(s,s.start()),['43']);
    if (mode === 'native') assert(s.describe().native.invocations > 0);
    const kernel = show(s, s.evaluate(`(values (functionp (macro-function 'step))
      (every #'boundp '(* ** *** + ++ +++ / // /// -))
      (subtypep 'condition 'standard-object) (subtypep 'method 'standard-object))`));
    assert.deepEqual(kernel,['T','T','T','T']);
    const results = show(s, s.evaluate(`(values (sample:next)
      (funcall (gethash *counter* *seen*)) (historical) (hit *counter*) *observed* (notice))`));
    assert.deepEqual(results,['44',':EARLIER',':LATER','12','1','1']);
    const storage = show(s, s.evaluate(`(setf (aref *alias* 0) 128)
      (values (array-element-type *wire*) (coerce *wire* 'list)
              (aref *alias* 1) (eq (array-displacement *alias*) *wire*))`));
    assert.deepEqual(storage, ['(UNSIGNED-BYTE 8)','(0 1 128 255)','255','T']);
    s.world.heap.collect();
    s.world.heap.verify();
    assert.equal(env.count(),1);
    console.log('consumer', JSON.stringify({mode, arch:process.arch, sha:sha(bytes), first:'43', kernel, results, storage,
      native:s.describe().native, collections:s.world.heap.describe().collections}));
  } finally { s.close(); }
}

const [job, option, file] = process.argv.slice(2);
function child(job, mode, file) {
  execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url),
    job,mode,file], {stdio:'inherit'});
}
if (job === 'produce') writeFileSync(file, produce(option));
else if (job === 'consume') consume(option, readFileSync(file));
else if (job === 'emit') {
  const probe = Buffer.from([0,255,65]);
  assert.deepEqual(gunzipSync(gzipSync(probe),{maxOutputLength:probe.length}), probe);
  assert.throws(() => gunzipSync(gzipSync(probe),{maxOutputLength:probe.length-1}));
  const bytes = produce('native'), compressed = gzipSync(bytes);
  assert.equal(sha(gunzipSync(compressed)),sha(bytes));
  console.log('verified gzip and SHA256 transport',compressed.length);
  console.log('IMAGE',process.arch,sha(bytes),compressed.toString('base64'));
} else if (job === 'receive') {
  const sender = process.arch === 'arm64' ? 'x64' : 'arm64';
  const record = readFileSync(option+'/43-'+sender+'.txt','utf8').trim().split(' ');
  assert.deepEqual(record.slice(0,2),['IMAGE',sender]);
  const bytes = gunzipSync(Buffer.from(record[3],'base64'), { maxOutputLength: artifactBytes });
  assert.equal(sha(bytes),record[2]);
  for (const target of ['vm','native']) consume(target,bytes);
} else {
  assert(job === 'process' || job === 'stress');
  const temp = mkdtempSync('/tmp/ctk-image-');
  try {
    for (const source of job === 'stress' ? ['vm'] : ['vm','native']) {
      const input = temp+'/'+source;
      child('produce', source, input);
      for (const target of job === 'stress' ? ['stress'] : ['vm','native']) child('consume', target, input);
    }
  } finally { rmSync(temp, {recursive:true, force:true}); }
}
