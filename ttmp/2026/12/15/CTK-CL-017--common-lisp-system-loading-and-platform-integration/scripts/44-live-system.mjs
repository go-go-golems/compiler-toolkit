import { imageFormat } from '../../../../../../apps/common-lisp/src/world/image.ts';
import assert from 'node:assert/strict';
import { fixture } from './20-fixture.mjs';
import { unframe } from '../../../../../../apps/common-lisp/src/world/artifact.ts';
fixture(['sample'], world => {
  world(({app,session,show}) => {
    app.load('sample');
    assert.deepEqual(show('(values (sample:next) (sample:next))'),['41','42']);
    const bytes = session.image().entry('SAMPLE','NEXT').save();
    const [arena] = unframe(imageFormat,bytes);
    console.log('SAMPLE in live ASDF',JSON.stringify({bytes:bytes.length,objects:arena.length,
      symbols:session.world.describe(),machine:session.describe().programs,heap:session.world.heap.describe()}));
  });
});
