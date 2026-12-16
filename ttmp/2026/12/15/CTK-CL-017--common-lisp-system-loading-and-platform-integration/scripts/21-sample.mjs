import assert from 'node:assert/strict';
import { readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './20-fixture.mjs';

function measure(app, show, label, expected) {
  const events = [];
  app.observe(e => {
    events.push(e);
    console.log(label, e.operation, e.component, e.outcome, e.input, e.output, e.cause, e.previous, e.key);
  });
  app.load('sample');
  const values = show('(values (sample:next) (sample:next))');
  console.log(label, 'SAMPLE', ...values);
  assert.deepEqual(values, expected);
  const done = name => events.filter(e => e.operation === name && e.outcome === 'done');
  return {
    compiled: done('compile-op').map(e => e.component),
    loaded: done('load-op').map(e => e.component),
    events,
  };
}
function edit(file, text) {
  const stat = statSync(file);
  writeFileSync(file, text);
  utimesSync(file, stat.atime, stat.mtime);
  assert.equal(Math.floor(statSync(file).mtimeMs / 1000), Math.floor(stat.mtimeMs / 1000));
}
const sequence = ['package', 'ops', 'reader'];
fixture(['sample'], (world, dir) => {
  world(({ app, show }) => {
    const cold = measure(app, show, 'cold', ['41','42']);
    assert.deepEqual(cold.compiled, sequence);
    assert.deepEqual(cold.loaded, sequence);
    const packageAction = cold.events.find(e => e.operation === 'compile-op' && e.component === 'package' && e.outcome === 'done');
    assert.equal(packageAction.output, '/cache/sample/package.ctkfasl');
    const built = app.actions().filter(a => {
      const e = a.describe();
      return e.operation === 'compile-op' && e.outcome === 'done';
    });
    assert.deepEqual(built.describe().map(e => e.component), sequence);
    const published = built.get(packageAction.id);
    assert.equal(published.help().summary, 'compile-op package done');
    const snapshot = published.describe();
    packageAction.inputs[0][0] = 'observer edit';
    snapshot.inputs[0][0] = 'query edit';
    assert.equal(published.describe().inputs[0][0], '/sample/sample.asd');
    const unchanged = measure(app, show, 'same-world', ['43','44']);
    assert.deepEqual(unchanged.compiled, []);
    assert.deepEqual(unchanged.loaded, []);
  });
  world(({ app, show }) => {
    const warm = measure(app, show, 'new-world', ['41','42']);
    assert.deepEqual(warm.compiled, []);
    assert.deepEqual(warm.loaded, sequence);
    const ops = join(dir, 'sample/ops.lisp');
    edit(ops, readFileSync(ops, 'utf8').replace('place 1)', 'place 2)'));
    const edited = measure(app, show, 'same-date-edit', ['42','44']);
    assert.deepEqual(edited.compiled, ['ops', 'reader']);
    assert.deepEqual(edited.loaded, ['ops', 'reader']);
    const consumer = edited.events.find(e => e.component === 'reader' && e.operation === 'compile-op' && e.outcome === 'done');
    console.log('consumer inputs', JSON.stringify(consumer.inputs));
    assert.ok(consumer.inputs.some(([path]) => path === '/sample/ops.lisp'));
    assert.ok(consumer.inputs.some(([path]) => path === '/sample/sample.asd'));
    edit(join(dir, consumer.output), 'truncated');
    const repaired = measure(app, show, 'corrupt-object', ['42','44']);
    assert.deepEqual(repaired.compiled, ['reader']);
    // An absent object and a surviving sidecar do not establish reuse.
    renameSync(join(dir, consumer.output), join(dir, 'removed.ctkfasl'));
    const missing = measure(app, show, 'missing-object', ['42','44']);
    assert.deepEqual(missing.compiled, ['reader']);
    // The inverse orphan is also a cache miss, even when the file loads.
    renameSync(join(dir, consumer.output + '.inputs'), join(dir, 'removed.inputs'));
    const orphan = measure(app, show, 'missing-record', ['42','44']);
    assert.deepEqual(orphan.compiled, ['reader']);
    const asd = join(dir, 'sample/sample.asd');
    edit(asd, readFileSync(asd, 'utf8').replace(':serial t', ':version "7" :serial t'));
    const definition = measure(app, show, 'same-date-asd', ['42','44']);
    assert.deepEqual(definition.compiled, sequence);
    assert.deepEqual(show('(asdf:component-version (asdf:find-system "sample"))'), ['"7"']);
  });
  world(({ app, show }) => {
    const clean = measure(app, show, 'new-policy', ['42','44']);
    assert.deepEqual(clean.compiled, sequence);
    assert.deepEqual(clean.loaded, sequence);
  }, 'new-compiler-policy');
});
