import assert from 'node:assert/strict';
import { restore } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { fixture } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-fixture.mjs';
import { census } from './01-observe.mjs';

fixture(['sample'], (world,dir,files) => {
  let image;
  world(({app,session,show}) => {
    app.load('sample');
    assert.deepEqual(show('(values (sample:next) (sample:next))'),['41','42']);
    image = session.image().entry('SAMPLE','NEXT').save();
  });
  const {backend,emit} = census('restored');
  const s = restore(image, session => {
    session.use(backend);
    systems(session.readEval(), files).sources('/sample').artifacts('/cache/', 'ctk-cl-017').resume();
  });
  try {
    const before = s.describe().native;
    console.log('BEFORE',JSON.stringify(before));
    for (const n of [43n,44n]) assert.equal(s.world.heap.integerValue(s.start()[0]),n);
    console.log('AFTER',JSON.stringify(s.describe().native));
  } finally { s.close(); }
  emit();
});
