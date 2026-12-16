// Observe ASDF's actual compile and load decisions. Each run owns a
// disposable tree with the pinned CL-017 sources and private output files.
import assert from 'node:assert/strict';
import { cpSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { native } from '@go-go-golems/ctk-common-lisp';
import { fixture } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-fixture.mjs';
import { reference } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-reference.mjs';

const sbcl = process.argv.includes('--sbcl');
const engine = process.argv.includes('--native') ? native((await import('@go-go-golems/ctk-run/window')).nativeWindow) : undefined;

fixture([], (world, dir) => {
  const root = join(dir, 'receipt-wire');
  cpSync(new URL('receipt-wire', import.meta.url), root, { recursive: true });
  function edit(file, from, to) {
    const path = join(root, file + '.lisp');
    const source = readFileSync(path, 'utf8');
    assert.ok(source.includes(from));
    const { atime, mtime } = statSync(path);
    writeFileSync(path, source.replace(from, to));
    utimesSync(path, atime, mtime);
  }
  function steps(run) {
    run('cold');
    if (!sbcl) run('warm');
    edit('schema', '*version-byte* 1', '*version-byte* 2');
    run('provider');
    edit('codec', 'cents "24"', 'cents "default"');
    run('fallback');
    edit('codec', 'cents "default"', 'cents "24"');
    run('repaired');
  }
  if (sbcl) {
    steps(step => {
      const out = reference(dir, new URL('02-reference.lisp', import.meta.url));
      const observations = out.split('\n').filter(line => /^(PACKET|HISTORY) /.test(line));
      assert.equal(observations.length, 2);
      for (const line of observations) console.log('SBCL', step, line);
    });
    return;
  }

  world(({ app, session, show }) => {
    app.sources('/receipt-wire').boot();
    if (engine) session.use(engine);
    steps(step => {
      const done = [];
      app.observe(e => {
        if (e.operation === 'compile-op' && e.outcome === 'done') done.push(e.component);
      });
      if (step !== 'cold') show('(setf receipt-wire::*events* nil)');
      const [result] = show('(let ((asdf:*compile-file-failure-behaviour* :error)) (handler-case (progn (asdf:load-system "receipt-wire") :loaded) (error (c) (list :error (type-of c)))))');
      console.log('CTK', step, 'BUILD', result, 'COMPILED', done.join(','));
      if (result === ':LOADED') console.log('CTK', step, 'PACKET', show('(receipt-wire:summary)')[0]);
      console.log('CTK', step, 'HISTORY', show('(receipt-wire:history)')[0]);
    });
  }, 'ctk-cl-021');
});
