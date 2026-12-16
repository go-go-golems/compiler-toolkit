// ASDF's graph is the only scheduler. The deliberately narrower candidate
// decides whether to reuse an archived consumer after the real build.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './20-fixture.mjs';

fixture([], (world, dir) => {
  const root = join(dir, 'edges');
  mkdirSync(root);
  function edit(name, text) {
    const path = join(root, name);
    const stat = statSync(path, { throwIfNoEntry: false });
    writeFileSync(path, text);
    if (stat) utimesSync(path, stat.atime, stat.mtime);
  }
  const source = (name, form) => edit(name + '.lisp', '(in-package :edges)\n' + form);
  const pkg = (more = '') => edit('package.lisp', `(defpackage :edges (:use :cl) (:export :advance :value ${more}))`);
  edit('edges.asd', `(defsystem "edges"
    :components ((:file "package")
                 (:file "base" :depends-on ("package"))
                 (:file "amount" :depends-on ("base"))
                 (:file "macro" :depends-on ("amount"))
                 (:file "unused" :depends-on ("package"))
                 (:file "consumer" :depends-on ("macro" "unused"))
                 (:file "independent" :depends-on ("package") :if-feature :ctk)
                 (:file "absent" :if-feature (:not :ctk))
                 (:file "setup" :depends-on ("package")))
    :perform (test-op (op c) (incf cl-user::*runs*)))`);
  pkg();
  source('base', '(defconstant +base+ 1)');
  source('amount', '(defun amount () +base+)');
  source('macro', `(defmacro advance (x) (+ x (funcall (symbol-function 'amount))))`);
  source('unused', '(defmacro unused () 1)');
  source('consumer', '(defun value () (+ (advance 40) #+bonus 10 #-bonus 0))');
  source('independent', '(defun other () 7)');
  source('setup', '(eval-when (:compile-toplevel) (setf cl-user::*build-flag* 17))');

  // These files observe undeclared contents and existence respectively.
  // The artifact directory can contain other compiler inputs too.
  edit('observed.asd', '(defsystem "observed" :components ((:file "observer") (:file "presence")))');
  edit('presence.lisp',
    '(in-package :cl-user) (defun feature-value () #.(if (probe-file "/cache/build-flag") 1 0))');
  edit('data', '7');
  edit('observer.lisp',
    '(in-package :cl-user) (defun hidden () #.(with-open-file (s "/edges/data") (read s)))');

  function start({ app, session, show }) {
    app.sources('/edges').boot();
    session.evaluate('(defparameter *runs* 0) (defparameter *build-flag* 0) (defparameter *previous* nil)');
    let runs = 0;
    function build(label, value, right, same = false) {
      const compiled = [];
      app.observe(e => {
        if (e.operation === 'compile-op' && e.outcome === 'done') compiled.push(e.component);
      });
      app.perform('test-op', 'edges');
      const got = show(`(values (edges:value) (edges::other) *runs* *build-flag*
                               (eq *previous* #'edges:value))`);
      console.log(label, 'compiled', compiled.join(','), 'packet', ...got);
      assert.deepEqual(got, [String(value), String(right), String(++runs), '17', same ? 'T' : 'NIL']);
      session.evaluate("(setf *previous* #'edges:value)");
      assert.ok(!compiled.includes('absent'));
      return compiled;
    }
    return build;
  }

  world(context => {
    const { app, session, show } = context;
    const build = start(context);
    const calls = new Set();
    session.observe(e => {
      if (e.file.endsWith('/consumer.lisp') && e.kind === 'macro' && e.operator === 'ADVANCE') calls.add(e.operator);
    });
    build('cold', 41, 7);
    session.observe();
    assert.deepEqual([...calls], ['ADVANCE']);
    const consumer = app.actions().describe().find(e => e.component === 'consumer' && e.operation === 'compile-op' && e.outcome === 'done');
    copyFileSync(join(dir, consumer.output), join(dir, 'previous.ctkfasl'));
    // Key the direct macro source and exported names used while compiling
    // this consumer. All other policy inputs are fixed during the trial.
    function candidate() {
      return createHash('sha256').update(JSON.stringify([...calls]))
        .update(readFileSync(join(root, 'consumer.lisp'))).update(readFileSync(join(root, 'macro.lisp')))
        .digest('hex');
    }
    const key = candidate();
    assert.deepEqual(build('repeat', 41, 7, true), []);
    source('independent', '(defun other () 20)');
    assert.deepEqual(build('disjoint-edit', 41, 20, true), ['independent']);
    source('unused', '(defmacro unused () 2)');
    assert.deepEqual(build('unused-dependency-edit', 41, 20), ['unused', 'consumer']);
    assert.equal(candidate(), key);
    source('amount', '(defun amount () (+ 1 +base+))');
    assert.deepEqual(build('indirect-edit', 42, 20), ['amount', 'macro', 'consumer']);
    assert.equal(candidate(), key);
    session.evaluate('(load #P"/previous.ctkfasl")');
    const stale = show('(edges:value)');
    console.log('direct-provider candidate', key, 'reused', ...stale, 'expected', 42);
    assert.deepEqual(stale, ['41']);
  });

  world(context => {
    const { app, session, show } = context;
    const build = start(context);
    assert.deepEqual(build('fresh-world', 42, 20), ['setup']);
    session.evaluate('(pushnew :bonus *features*)');
    assert.ok(build('feature-edit', 52, 20).includes('consumer'));
    pkg(':other');
    assert.ok(build('export-edit', 52, 20).includes('consumer'));
    assert.deepEqual(show('(edges:other)'), ['20']);
    app.load('observed');
    assert.deepEqual(show('(values (hidden) (feature-value))'), ['7', '0']);
    edit('data', '9');
    writeFileSync(join(dir, 'cache/build-flag'), 'enabled');
    app.load('observed');
    assert.deepEqual(show('(values (hidden) (feature-value))'), ['9','1']);
    const flags = app.actions().describe().filter(e => e.component === 'presence' && e.operation === 'compile-op' && e.outcome === 'done');
    console.log('presence', flags.map(e => e.cause));
    assert.deepEqual(flags.map(e => e.cause), ['undeclared reads /cache/build-flag', 'undeclared reads /cache/build-flag']);
    const external = app.actions().describe().filter(e => e.component === 'observer' && e.operation === 'compile-op' && e.outcome === 'done');
    console.log('untracked', external.map(e => e.cause));
    assert.deepEqual(external.map(e => e.cause), ['undeclared reads /edges/data', 'undeclared reads /edges/data']);
  });
  source('base', '(defconstant +base+ 3)');
  for (const clean of [false, true]) world(context => {
    const build = start(context);
    context.session.evaluate('(pushnew :bonus *features*)');
    const compiled = build(clean ? 'clean' : 'constant-edit', 54, 20);
    if (!clean) assert.deepEqual(compiled, ['base', 'amount', 'macro', 'consumer', 'setup']);
  }, clean ? 'clean-build' : undefined);
});
