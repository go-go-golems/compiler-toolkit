import { Session, native, onEntry, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('./01-probe.lisp', import.meta.url),'utf8');
const src = new Session();
let image;
try {
  src.evaluate(source, 'build-impact.lisp');
  image = src.image().entry('CL-USER','BUILD-REPORT').save();
} finally { src.close(); }
for (const mode of ['vm','entry']) {
  const s = restore(image, session => {
    if (mode === 'entry') session.use(onEntry(native(nativeWindow)).when(e => e.id !== 0));
  });
  try {
    for (const [u,want] of [[0,'(1 2)'],[2,'NIL'],[0,'(1 2)']]) {
      const actual = printer(s.world).print(s.start(s.world.heap.integer(BigInt(u)))[0]);
      assert.equal(actual,want);
    }
    const {linked, invocations} = s.describe().native;
    assert.equal(linked>0, mode==='entry');
    console.log('IMPACT',process.arch,mode,image.length,linked,invocations);
  } finally {s.close();}
}
