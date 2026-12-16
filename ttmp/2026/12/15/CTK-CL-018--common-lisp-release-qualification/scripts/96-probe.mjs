import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { allocationProbe } from './96-memory.mjs';

const s=new Session();
try {
  const measure=allocationProbe(s);
  const stats=measure();
  console.log('ALLOCATOR',JSON.stringify({arch:process.arch,node:process.version,...stats}));
  s.world.heap.verify();
  const [result]=s.evaluate('(+ 20 22)');
  assert.equal(s.world.heap.integerValue(result),42n);
} finally { s.close(); }
