// One host emits bytes to the Gate log. Save the FASL line as recorded in
// log/03, then submit --receive on the other host to exercise those bytes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CompiledFile, Session, native, printer } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const name = file => new URL(file, import.meta.url);
const cwd = mkdtempSync('/tmp/ctk-transfer-');
const files = nodeFiles(cwd);
function session(nativeCode, body) {
  const s = new Session().files(files);
  try {
    if (nativeCode) s.use(native(nativeWindow));
    const p = printer(s.world);
    body(s, source => s.evaluate(source).map(x => p.print(x)));
  } finally { s.close(); }
}

const source = `(defun tick () (let ((box (load-time-value (list 40)))) (incf (car box))))
  (values (tick) (tick) -12345678901234567890123456789 7/9
          (eq '#1=(x . #1#) (cdr '#1#)) (tagbody start (go end) end)
          (let ((bytes '#.(make-array 3 :element-type '(unsigned-byte 8) :initial-contents '(0 128 255))))
            (list (array-element-type bytes) (coerce bytes 'list))))`;
const expected = ['41','42','-12345678901234567890123456789','7/9','T','NIL','((UNSIGNED-BYTE 8) (0 128 255))'];

function emit() {
  // Minimal round trip of the log transport before exporting actual bytes.
  assert.deepEqual(Buffer.from(Buffer.from([0,255]).toString('base64'),'base64'), Buffer.from([0,255]));
  session(false, (s, run) => {
    s.readEval();
    writeFileSync(cwd+'/ticks.lisp', source);
    run('(compile-file "/ticks.lisp")');
    const bytes = readFileSync(cwd+'/ticks.ctkfasl');
    const file = CompiledFile.decode(bytes);
    const p = printer(s.world);
    assert.deepEqual(s.load(file).map(x => p.print(x)),expected);
    console.log(process.arch, bytes.length, sha(bytes), file.describe());
    console.log('FASL',process.arch,bytes.toString('base64'));
  });
}
function receive() {
  const sender = process.arch === 'arm64' ? 'x64' : 'arm64';
  const header = readFileSync(name('../sources/16-v2-'+sender+'.txt'),'utf8');
  const record = header.match(/FASL (x64|arm64) ([A-Za-z0-9+/=]+)/);
  assert(record && record[1] === sender);
  const bytes = Buffer.from(record[2],'base64');
  assert(header.includes(sha(bytes)));
  writeFileSync(cwd+'/from-'+sender+'.ctkfasl', bytes);
  for (const nativeCode of [false,true]) session(nativeCode,(s,run)=>{
    const p = printer(s.world);
    const packet = s.load(CompiledFile.decode(bytes)).map(x => p.print(x));
    assert.deepEqual(packet,expected);
    assert.deepEqual(run('(tick)'),['43']);
    assert.deepEqual(run('(load "/from-'+sender+'.ctkfasl") (tick)'),['43']);
    const borrowed = run(`(require :ctk-gray)
      (defclass borrowed (ctk.gray:fundamental-binary-input-stream)
        ((source :initarg :source :reader borrowed-source)))
      (defmethod ctk.gray:stream-read-sequence ((s borrowed) seq start end)
        (read-sequence seq (borrowed-source s) :start start :end end))
      (with-open-file (file "/from-${sender}.ctkfasl" :element-type '(unsigned-byte 8))
        (let ((stream (make-instance 'borrowed :source file)))
          (values (load stream) (tick) (open-stream-p stream) (open-stream-p file)
                  (= (file-position file) (file-length file)))))`);
    assert.deepEqual(borrowed,['T','43','T','T','T']);
    if (nativeCode) assert(s.describe().native.invocations > 0);
    console.log(sender, '->',process.arch,sha(bytes),{nativeCode,packet,borrowed});
  });
}
function compare() {
  for (const [step, goal] of [[1,['41','42']],[2,['42','44']]]) {
    const names = ['package','ops','reader'];
    for (const file of names) {
      const src = readFileSync(name('sample/'+file+'.lisp'),'utf8');
      writeFileSync(cwd+'/'+file+'.lisp',src.replace('place 1)','place '+step+')'));
    }
    const reference = execFileSync('sbcl',['--noinform','--no-sysinit','--no-userinit','--disable-debugger',
      '--script',fileURLToPath(name('11-reference.lisp'))],{ cwd, encoding:'utf8' });
    assert(reference.includes('SAMPLE '+goal.join(' ')),reference);
    session(false, (_s, run) => {
      for (const file of names) {
        assert.deepEqual(run('(load (compile-file "/'+file+'.lisp"))'), ['T']);
      }
    });
    // Load only compiled files into new worlds, including the backend that
    // generates host-native regions from the newly lowered Core.
    for (const nativeCode of [false,true]) session(nativeCode,(s,run)=>{
      for (const file of names) assert.deepEqual(run('(load "/'+file+'.ctkfasl")'), ['T']);
      assert.deepEqual(run('(values (sample:next) (sample:next))'),goal);
      if (nativeCode) assert(s.describe().native.invocations > 0);
      console.log({step,nativeCode,reference:reference.trim(),result:goal});
    });
  }
}
try {
  if (process.argv.includes('--receive')) receive();
  else if (process.argv.includes('--sbcl')) compare();
  else emit();
} finally { files.close(); rmSync(cwd,{recursive:true,force:true}); }
