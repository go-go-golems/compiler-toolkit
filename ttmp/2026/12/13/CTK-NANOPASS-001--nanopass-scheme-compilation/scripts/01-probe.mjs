// Inspect the existing public frontend. Do not invoke a compiler test suite.
import {read,expand} from '@go-go-golems/ctk-scheme';
const src = '(import (scheme base)) (let ((x 40)) ((lambda (y) (+ x y)) 2))';
const c = expand(read(src, 'capture.scm'));
console.log('main',c.main.kind,'procedures',c.procedures.length);
for (const p of c.procedures.filter(p=>p.params.some(b=>b.name==='y')&&[...p.free].some(b=>b.name==='x'))) {
  console.log('lambda',p.id,'body',p.body.kind,'free',[...p.free].map(b=>[b.name,b.id,b.cell]),'params',p.params.map(b=>[b.name,b.id]));
}
console.log('x bindings',c.bindings.filter(b=>b.name==='x').map(b=>b.id));
