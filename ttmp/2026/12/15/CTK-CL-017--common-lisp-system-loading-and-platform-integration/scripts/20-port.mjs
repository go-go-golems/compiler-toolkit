import assert from 'node:assert/strict';
import { fixture } from './20-fixture.mjs';

fixture(['sample'], world => world(({ app, session, show }) => {
  const observed = [];
  const history = app.actions();
  app.observe(event => observed.push(event)).doc(({ params }) => ({ summary: params.sources.join() }));
  assert.equal(app.help().summary, '/sample/');
  assert.deepEqual(history.describe(), []);
  assert.equal(session.world.findPackage('ASDF'), undefined);
  assert.deepEqual(observed, []);
  app.boot();
  console.log('ASDF',show('(values (asdf:asdf-version) (uiop:implementation-identifier) (namestring (uiop:getcwd)) *modules*)'));
  assert.deepEqual(show('(asdf:asdf-version)'),['"3.3.7.3"']);
  console.log('Registry',show('(values (uiop:implementation-type) (namestring (uiop:xdg-cache-home)))'));
  assert.deepEqual(show('(uiop:implementation-type)'),[':CTK',':CTK']);
  assert.deepEqual(show('(namestring (uiop:xdg-cache-home))'),['"/cache/"']);
  for (const n of ['asdf','uiop']) assert.deepEqual(show(`(asdf:system-version (asdf:registered-system "${n}"))`),['"3.3.7.3"']);
  session.evaluate(`(defvar cl-user::*performed* 0)
                    (defvar cl-user::*escape* nil)
                    (asdf:defsystem "inline"
                      :pathname #P"/sample/"
                      :perform (asdf:test-op (o c)
                                 (when cl-user::*escape* (throw 'declined :declined))
                                 (values (incf cl-user::*performed*) nil :ready)))`);
  app.perform('test-op','inline');
  console.log('Observed', history.describe());
  assert.deepEqual(show('cl-user::*performed*'), ['1']);
  assert.deepEqual(observed, history.describe());
  assert.ok(observed.some(e => e.operation === 'test-op' && e.component === 'inline' && e.outcome === 'done'));

  // Calling the generic directly exposes the method's own return values.
  // OPERATE itself returns information about the operation and its plan.
  const call = `(asdf:perform (asdf:make-operation 'asdf:test-op) (asdf:find-system "inline"))`;
  assert.deepEqual(show(`(catch 'declined (let ((*escape* t)) ${call}))`), [':DECLINED']);
  assert.deepEqual(show(call), ['2', 'NIL', ':READY']);
  const completed = history.filter(a => a.describe().operation === 'test-op').map(a => a.describe().outcome);
  console.log('Inline outcomes', completed);
  assert.deepEqual(completed, ['done', 'failed', 'done']);
}));
