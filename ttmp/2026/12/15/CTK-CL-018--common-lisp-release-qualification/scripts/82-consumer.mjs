import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, CompiledFile, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [operation,backend,dir] = process.argv.slice(3);
const pkg = 'COMMON-LISP-USER', name = 'NEXT';
const sha = data => createHash('sha256').update(data).digest('hex');
const configure = s => { if (backend === 'native') s.use(native(nativeWindow)); };
const put = (file,data) => writeFileSync(join(dir,file),data);
const read = file => readFileSync(join(dir,file));
const id = () => ['state.lisp','state.fasl','state.img'].map(file => [file,read(file).length,sha(read(file))]);

function run(s, total, delta, entry=false) {
  const p = printer(s.world), word = s.world.heap.integer(BigInt(delta));
  const n = s.describe().native.invocations;
  const values = entry ? s.start(word) : s.call(s.world.package(pkg).find(name),word);
  const entries = s.describe().native.invocations - n;
  const packet = values.map(w => p.print(w));
  const sum = total+delta;
  console.log(operation,backend,entry ? 'start' : 'call','native entries',entries,JSON.stringify(packet));
  assert.equal(entries > 0,backend === 'native');
  assert.deepEqual(packet,[String(40+sum),'1',String((254+sum)%256),'T','T','T','(UNSIGNED-BYTE 8)','(128 255)']);
}

function refusals(data, marker, open) {
  const magic = Buffer.from(marker+'\0');
  assert(data.subarray(0,magic.length).equals(magic));
  const wrong = Buffer.from(data), corrupt = Buffer.from(data);
  wrong[magic.length-2] = '0'.charCodeAt(0);
  corrupt[corrupt.length-1] ^= 1;
  for (const [bytes,message] of [
    [wrong,'expected artifact format '+marker],
    [data.subarray(0,-1),'wrong artifact length'],
    [corrupt,'wrong artifact checksum'],
  ]) assert.throws(()=>open(bytes),{message});
  console.log('rejected wrong format, truncation, corrupt checksum for',marker);
}

if (operation === 'write') {
  const s = new Session().readEval();
  try {
    configure(s);
    put('state.fasl',s.compile(read('state.lisp').toString(),'/application/state.lisp').encode());
    s.load(CompiledFile.decode(read('state.fasl')));
    run(s,0,5);
    put('state.img',s.image().entry(pkg,name).save());
    put('digests.json',JSON.stringify(id()));
    console.log('sent',JSON.stringify(id()));
  } finally { s.close(); }
} else {
  assert.deepEqual(id(),JSON.parse(read('digests.json')));
  const fasl = read('state.fasl'), image = read('state.img');
  if (operation === 'read') {
    refusals(fasl,'CTK-FASL/1',bytes=>CompiledFile.decode(bytes));
    refusals(image,'CTK-IMAGE/3',bytes=>restore(bytes));
    const fresh = new Session();
    try {
      configure(fresh);
      fresh.load(CompiledFile.decode(fasl));
      run(fresh,0,3);
      run(fresh,3,7);
    } finally { fresh.close(); }
  }
  const resumed = restore(image,configure);
  try {
    run(resumed,5,3,true);
    run(resumed,8,7,true);
  } finally { resumed.close(); }
}
