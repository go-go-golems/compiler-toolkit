import assert from 'node:assert/strict';
import { readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { printer, restore } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { fixture } from './20-fixture.mjs';

fixture(['sample'], (world, dir, files) => {
  let image;
  world(({ app, session, show }) => {
    app.load('sample');
    assert.deepEqual(show('(values (sample:next) (sample:next))'), ['41','42']);
    image = session.image().entry('SAMPLE','NEXT').save();
    console.log('ASDF image', image.length, 'bytes');
  });
  // Restoration must only bind the live services, without loading or
  // compiling the bootstrap a second time.
  renameSync(join(dir,'cl-asdf'), join(dir,'unavailable'));
  // Restoring connects services without source reads. The first action
  // must still match the registry encoded by the saved planner.
  let wrong;
  const redirected = restore(image, fresh => {
    wrong = systems(fresh.readEval(), files).sources('/sample').artifacts('/alternative/', 'ctk-cl-017').resume();
  });
  try {
    assert.throws(() => wrong.load('sample'), /ASDF registry or implementation differs/);
    assert.deepEqual(wrong.actions().describe(), []);
    console.log('Rejected a redirected cache before performing an action');
  } finally { redirected.close(); }
  let app;
  const session = restore(image, fresh => {
    app = systems(fresh.readEval(), files).sources('/sample').artifacts('/cache/', 'ctk-cl-017').resume();
  });
  try {
    assert.deepEqual(app.actions().describe(), []);
    const p = printer(session.world);
    const show = source => session.evaluate(source).map(w => p.print(w));
    function load(label) {
      const compiled = [];
      app.observe(e => {
        if (e.outcome === 'done' && e.operation === 'compile-op') compiled.push(e.component);
      }).load('sample');
      const packet = show('(values (sample:next) (sample:next))');
      console.log(label, compiled, packet);
      return [compiled, packet];
    }
    function edit(name, old, replacement) {
      const filename = join(dir, 'sample', name), stat = statSync(filename);
      writeFileSync(filename, readFileSync(filename, 'utf8').replace(old, replacement));
      utimesSync(filename, stat.atime, stat.mtime);
    }
    assert.deepEqual(load('restore'), [[], ['43','44']]);
    edit('ops.lisp', 'place 1)', 'place 2)');
    assert.deepEqual(load('provider edit'), [['ops','reader'], ['42','44']]);
    edit('sample.asd', ':serial t', ':version "7" :serial t');
    assert.deepEqual(load('definition edit'), [['package','ops','reader'], ['42','44']]);
    assert.deepEqual(show('(asdf:component-version (asdf:find-system "sample"))'), ['"7"']);
  } finally { session.close(); }
});
