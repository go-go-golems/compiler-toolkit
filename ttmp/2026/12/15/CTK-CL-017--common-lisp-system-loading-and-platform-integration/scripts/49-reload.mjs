// Exercise the same feature-driven rebuild that exhausted the heap in r8285.
import assert from 'node:assert/strict';
import { native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { grayPort } from './12-gray-port.mjs';
import { fixture } from './20-fixture.mjs';

fixture(['cl-ppcre','trivial-gray-streams','flexi-streams'], (world, dir) => {
  grayPort(dir);
  world(({app, session, show}) => {
    const evidence = [];
    let files = [];
    const stats = phase => {
      const { native, programs, heap } = session.describe();
      console.log('RELOAD', JSON.stringify({
        phase, arch:process.arch, node:process.version, memory:process.memoryUsage(),
        peakKiB:process.resourceUsage().maxRSS, programs, heap, native, files,
      }));
    };
    app.boot();
    session.use(native(nativeWindow));
    app.observe(event => {
      if (event.operation === 'compile-op' && event.outcome === 'done') files.push(event.component);
    });
    stats('ASDF');
    for (const phase of ['first','feature change','current']) {
      files = [];
      app.load('cl-ppcre/test');
      evidence.push(files);
      const before = session.describe().native.invocations;
      const result = show('(cl-ppcre:scan "(a+)(b)?" "xxaaab!")');
      assert.deepEqual(result, ['2','6','#(2 5)','#(5 6)']);
      assert(session.describe().native.invocations > before);
      stats(phase);
    }
    // Both initial builds must actually compile the test code, followed
    // by a third operation with no compilation. No extra GC between them.
    for (const files of evidence.slice(0,2)) assert(files.includes('perl-tests'));
    assert.deepEqual(evidence[2], []);
    session.world.heap.collect();
    session.world.heap.verify();
    globalThis.gc();
    stats('collected');
  });
});
