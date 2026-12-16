import assert from 'node:assert/strict';
import { cpSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { fixture } from './20-fixture.mjs';
import { reference } from './20-reference.mjs';

const backend = process.argv.includes('--native') ? native((await import('@go-go-golems/ctk-run/window')).nativeWindow) : undefined;
const roots = ['cl-alexandria', 'cl-ppcre'];
const input = new URL('../../../../../../apps/common-lisp/examples/event-report/', import.meta.url);
const report = `(multiple-value-list (with-open-file (in "/event-report/events.txt")
                                      (event-report:summarize in)))`;
const expected = slow => `((("api" 3 1 ${slow} 300 249) ("ledger" 2 1 1 510 510) ("worker" 1 0 0 12 12)) (3))`;
fixture(roots, (world, dir, files) => {
  cpSync(input, join(dir, 'event-report'), {recursive:true});
  function change() {
    const path = join(dir, 'event-report/rules.lisp');
    const stat = statSync(path);
    writeFileSync(path, readFileSync(path,'utf8').replace('milliseconds 400', 'milliseconds 200'));
    utimesSync(path, stat.atime, stat.mtime);
  }
  if (process.argv.includes('--sbcl')) {
    for (const slow of [1,2]) {
      if (slow === 2) change();
      const result = reference(dir, '26-reference.lisp').split('\n').find(line => line.startsWith('REPORT '));
      console.log('SBCL', result);
      assert.equal(result, 'REPORT ' + expected(slow));
    }
    return;
  }
  let image;
  world(({ app, session, show }) => {
    app.sources('/event-report').boot();
    if (backend) session.use(backend);
    // CL-PPCRE advertises :CL-PPCRE at load time. The first follow-up
    // operation sees this new reader feature and must revalidate providers.
    for (const phase of ['cold', 'feature-change', 'warm', 'edit']) {
      const slow = phase === 'edit' ? 2 : 1;
      if (phase === 'edit') change();
      const compiled = [];
      app.observe(e => {
        if (e.operation === 'compile-op' && e.outcome === 'done') compiled.push(e.input);
      }).load('event-report');
      const before = session.describe().native.invocations;
      const [packet] = show(report);
      const invocations = session.describe().native.invocations - before;
      console.log('CTK', { phase, slow, compiled, packet, invocations });
      if (backend) assert.ok(invocations > 0);
      assert.equal(packet, expected(slow));
      if (phase === 'warm') assert.deepEqual(compiled, []);
      if (phase === 'edit') assert.deepEqual(compiled, [
        '/event-report/rules.lisp', '/event-report/parser.lisp', '/event-report/summary.lisp',
      ]);
    }
    image = session.image().save();
  });
  const session = restore(image, s => {
    systems(s.readEval(), files).sources(...roots.map(root => '/' + root), '/event-report')
      .artifacts('/cache/', 'ctk-cl-017').resume();
  });
  try {
    const packet = printer(session.world).print(session.evaluate(report)[0]);
    console.log('Image', image.length, 'bytes', packet);
    assert.equal(packet, expected(2));
  } finally { session.close(); }
});
