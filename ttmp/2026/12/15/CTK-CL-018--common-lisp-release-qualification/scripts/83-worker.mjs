import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Session, CompiledFile, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [target,...files] = process.argv.slice(3);
const reader = Number(target);
assert([1,2,3].includes(reader));
const core = image => image === 1 ? 1 : 2;
const source = readFileSync('state.lisp','utf8');
const pkg = 'COMMON-LISP-USER', name = 'ADVANCE';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
console.log(process.version,process.arch,'core',core(reader),'image',reader,'source',sha(source));

// The text representation is only for transport via Gate's local log.
// Confirm the byte lengths, digests and actual wire markers independently.
function specimen(bytes,rev) {
  const [fasl,image] = bytes;
  assert(fasl.subarray(0,11).equals(Buffer.from('CTK-FASL/1\0')));
  assert(fasl.includes('ctk-cl-core/'+core(rev)));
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
function exercise([fasl,image],producer) {
  const match = core(producer)===core(reader);
  let environment;
  if (match) {
    const cold = new Session();
    try {
      cold.use(native(nativeWindow));
      cold.load(CompiledFile.decode(fasl));
      const symbol = cold.world.package(pkg).find(name);
      const n = cold.describe().native.invocations;
      packet(cold,cold.call(symbol,cold.world.heap.integer(7n)),17);
      const entries = cold.describe().native.invocations-n;
      assert(entries > 0);
      console.log('accepted compiled file 17, native entries',entries);
      environment = state(cold);
      console.log('fresh STEP, histories, condition, method',JSON.stringify(environment));
      if (reader === 3) assert.deepEqual(environment,['T','(T T T T T T T T T T)','T','T']);
    } finally { cold.close(); }
  } else {
    const message = 'invalid compiled file runtime revision';
    assert.throws(()=>CompiledFile.decode(fasl),{message});
    console.log('rejected',message);
  }
  if (producer === reader) {
    const warm = restore(image);
    try {
      packet(warm,warm.start(warm.world.heap.integer(7n)),22);
      packet(warm,warm.start(warm.world.heap.integer(1n)),23);
      const resumed = state(warm);
      console.log('resumed STEP, histories, condition, method',JSON.stringify(resumed));
      assert.deepEqual(resumed,environment);
      console.log('accepted matching image 22 and 23, initialized once');
    } finally { warm.close(); }
  } else {
    const message = 'expected artifact format CTK-IMAGE/'+reader;
    assert.throws(()=>restore(image),{message});
    console.log('rejected',message);
  }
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
    return specimen([fasl,Buffer.from(s.image().entry(pkg,name).save())],reader);
  } finally { s.close(); }
}

// The current pair has one independent producer per architecture. In a
// rehearsal, test other releases before resuming any matching saved bytes.
const revisions = [1,2,3,3];
function retained(matching) {
  assert.equal(files.length,revisions.length);
  files.forEach((file,i)=>{
    const producer = revisions[i];
    if ((producer === reader) === matching) {
      console.log('input',file);
      exercise(read(file,producer),producer);
    }
  });
}
if (files.length) retained(false);
const rebuilt = compile();
exercise(rebuilt,reader);
if (files.length) retained(true);
else emit(rebuilt);
