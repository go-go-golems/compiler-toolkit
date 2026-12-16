import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Session, CompiledFile, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [mode,before,after] = process.argv.slice(3);
const revision = mode === 'upgrade' ? 2 : 1;
const source = readFileSync('state.lisp','utf8');
const pkg = 'COMMON-LISP-USER', name = 'ADVANCE';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
console.log(mode,process.version,process.arch,'core and image',revision,'source',sha(source));

// The text representation is only for transport via Gate's local log.
// Confirm the byte lengths, digests and actual wire markers independently.
function specimen(bytes,rev) {
  const [fasl,image] = bytes;
  assert(fasl.subarray(0,11).equals(Buffer.from('CTK-FASL/1\0')));
  assert(fasl.includes('ctk-cl-core/'+rev));
  assert(image.subarray(0,12).equals(Buffer.from('CTK-IMAGE/'+rev+'\0')));
  console.log('pair',rev,...bytes.map(b=>[b.length,sha(b)].join('/')));
  return bytes;
}
function read(file,rev) {
  const lines = readFileSync(file,'utf8').trim().split('\n');
  assert.equal(lines.length,2);
  return specimen(lines.map((line,i)=>{
    const [tag,type,raw,digest,data] = line.split(' ');
    assert.equal(tag,'HISTORY');
    assert.equal(type,i ? 'IMAGE' : 'FASL');
    const bytes = gunzipSync(Buffer.from(data,'base64'),{maxOutputLength:Number(raw)});
    assert.equal(bytes.length,Number(raw));
    assert.equal(sha(bytes),digest);
    return bytes;
  }),rev);
}
function emit(bytes) {
  bytes.forEach((b,i)=>console.log('HISTORY',i ? 'IMAGE' : 'FASL',b.length,sha(b),gzipSync(b).toString('base64')));
}
function packet(s,words,total) {
  const p = printer(s.world);
  assert.deepEqual(words.map(w=>p.print(w)),[String(total),'1']);
}
function state(s) {
  const p = printer(s.world);
  const words = s.evaluate(`(values
    (and (macro-function 'step) t)
    (mapcar #'boundp '(* ** *** + ++ +++ / // /// -))
    (subtypep 'condition 'standard-object)
    (subtypep 'method 'standard-object))`);
  return words.map(w=>p.print(w));
}
function check([fasl,image]) {
  const cold = new Session();
  let current;
  try {
    cold.use(native(nativeWindow));
    cold.load(CompiledFile.decode(fasl));
    const symbol = cold.world.package(pkg).find(name);
    const n = cold.describe().native.invocations;
    packet(cold,cold.call(symbol,cold.world.heap.integer(7n)),17);
    const entries = cold.describe().native.invocations-n;
    assert(entries > 0);
    console.log('accepted compiled file 17, native entries',entries);
    current = state(cold);
    console.log('fresh STEP, histories, condition, method',JSON.stringify(current));
  } finally { cold.close(); }
  const warm = restore(image);
  try {
    packet(warm,warm.start(warm.world.heap.integer(7n)),22);
    packet(warm,warm.start(warm.world.heap.integer(1n)),23);
    console.log('accepted matching FASL 17, image 22 and 23, initialized once');
    const resumed = state(warm);
    console.log('resumed STEP, histories, condition, method',JSON.stringify(resumed));
    assert.deepEqual(resumed,current);
  } finally { warm.close(); }
}
function compile() {
  const s = new Session();
  try {
    s.use(native(nativeWindow));
    const fasl = Buffer.from(s.compile(source,'/application/state.lisp').encode());
    s.load(CompiledFile.decode(fasl));
    const n = s.describe().native.invocations;
    packet(s,s.call(s.world.package(pkg).find(name),s.world.heap.integer(5n)),15);
    const entries = s.describe().native.invocations - n;
    assert(entries > 0);
    console.log('rebuilt from source, advanced to 15, native entries',entries);
    return specimen([fasl,Buffer.from(s.image().entry(pkg,name).save())],revision);
  } finally { s.close(); }
}
function reject([fasl,image]) {
  const runtime = 'invalid compiled file runtime revision';
  const format = 'expected artifact format CTK-IMAGE/'+revision;
  assert.throws(()=>CompiledFile.decode(fasl),{message:runtime});
  assert.throws(()=>restore(image),{message:format});
  console.log('rejected unmatched pair',runtime,format);
}

if (mode === 'legacy') {
  const saved = compile();
  check(saved);
  emit(saved);
} else if (mode === 'upgrade') {
  reject(read(before,1));
  const rebuilt = compile();
  check(rebuilt);
  if (after) check(read(after,2));
  else emit(rebuilt);
} else {
  assert.equal(mode,'rollback');
  reject(read(after,2));
  check(read(before,1));
}
