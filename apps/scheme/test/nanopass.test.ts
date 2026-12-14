import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile, compileNanopass, experiment, expand, read } from '../src/index.ts';
import { verify } from '../src/nanopass/languages.ts';
import { rewrite } from '../src/nanopass/walk.ts';
import { verifyWholeFile } from './chibi/whole.ts';

function compare(source: string, expected: unknown) {
  assert.deepEqual(compile(source).run(), expected, source);
  assert.deepEqual(compileNanopass(source).run(), expected, source);
}

test('Nanopass preserves binding identities and the original cached Core while traversing every body', () => {
  const g = experiment('(import (scheme base)) (let ((x 40)) ((lambda (y) (+ x y)) 2))', 'capture.scm');
  const { core, expressions } = g.get('L0');
  const original = core.bindings.slice();
  let visits = 0;
  const copy = rewrite(core, e => { visits++; return e; });
  assert.deepEqual(copy, core);
  assert.equal(visits, expressions);
  const final = g.get('L3').core;
  assert.equal(g.runs('L0'), 1);
  assert.equal(core.bindings.length, original.length);
  original.forEach((b, i) => assert.equal(final.bindings[i], b));
  assert.ok(final.bindings.length > original.length);
  for (const b of final.bindings.slice(original.length)) {
    assert.equal(b.cell, false);
    assert.ok(b.at);
  }
  assert.equal(final.procedures.length, core.procedures.length);
  core.procedures.forEach((p, i) => assert.equal(final.procedures[i].free, p.free));
});

test('Nanopass diagnoses copied or out-of-scope bindings and missing procedure references', () => {
  const core = expand(read('(let ((x 1)) x)'));
  const binding = core.bindings[0], at = 'bad.scm:1:1';
  assert.throws(() => verify('L0', { ...core, main: { kind: 'get', at, binding: { ...binding } } }),
    /L0 noncanonical binding x at bad.scm:1:1/);
  assert.throws(() => verify('L0', { ...core, main: { kind: 'get', at, binding } }),
    /L0 out of scope x at bad.scm:1:1/);
  assert.throws(() => verify('L0', { ...core, main: { kind: 'lambda', at, code: 0 } }),
    /L0 unknown procedure 0 at bad.scm:1:1/);
});

test('Nanopass enforces the sequence, predicate and operand restrictions at their first boundary', () => {
  const g = experiment('(if (begin (begin 1 2) (not #t)) 3 (cons 4 (cons 5 6)))', 'language.scm');
  assert.throws(() => verify('L1', g.get('L0').core), /L1 expected flat sequence at language.scm/);
  assert.throws(() => verify('L2', g.get('L1').core), /L2 expected atomic test at language.scm/);
  assert.throws(() => verify('L3', g.get('L2').core), /L3 expected atomic operand at language.scm/);
  assert.ok(g.get('L3').expressions > g.get('L2').expressions);
  const call = experiment('((lambda (x) x) 42)');
  assert.throws(() => verify('L3', call.get('L2').core), /L3 expected atomic operator/);
});

test('Nanopass reads mutable operators and operands in order and preserves conditional effects', () => {
  compare('(let ((x 1)) (cons x (begin (set! x 2) x)))', '(1 . 2)');
  compare('(let ((f (lambda (x) x))) (f (begin (set! f (lambda (x) 0)) 42)))', 42);
  compare('(let ((x 0)) (if (begin (set! x 1) 0) x (begin (set! x 2) x)))', 1);
});

test('Nanopass preserves hygiene, recursive calls, rest arguments and reified continuations', () => {
  compare(readFileSync(new URL('../examples/03-hygiene.scm', import.meta.url), 'utf8'), 42);
  compare(readFileSync(new URL('../examples/01-mutual.scm', import.meta.url), 'utf8'), -32664);
  compare('(apply (lambda (x . rest) (cons x rest)) (list 1 2 3))', '(1 2 3)');
  compare('(call-with-values (lambda () (call/cc (lambda (k) (k 19 23)))) +)', 42);
});

test('Nanopass runs every pinned Chibi observation in order on Mid', () => {
  const result = verifyWholeFile((source, file, modules) => {
    const app = compileNanopass(source, file, modules);
    for (const stage of ['L0', 'L1', 'L2', 'L3'] as const) {
      const { expressions, core } = app.stages.get(stage);
      console.log('Nanopass', stage, expressions, 'expressions', core.bindings.length, 'bindings');
    }
    return app;
  });
  console.log('Nanopass Chibi', result);
});
