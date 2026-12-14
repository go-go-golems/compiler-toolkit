import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile, compileNanopass, compiler, experiment, expand, read } from '../src/index.ts';
import { verify } from '../src/nanopass/languages.ts';
import { rewrite } from '../src/nanopass/walk.ts';
import { verifyWholeFile } from './chibi/whole.ts';

for (const first of ['direct', 'checked'] as const) test('one expansion for both routes, requesting ' + first + ' first', () => {
  const source = '(let ((f (lambda (x) x))) (f (begin (set! f (lambda (x) 0)) 42)))';
  const g = compiler(source, { file: 'order.scm' });
  const other = first === 'direct' ? 'checked' : 'direct';
  assert.deepEqual(g.stages().filter(s => s.label).map(s => s.name), ['direct', 'checked']);
  assert.ok(g.stages().every(s => s.help().summary && s.runs === 0));
  const original = g.get(first);
  assert.equal(original.run(), 42);
  assert.equal(g.runs(other), 0);
  assert.equal(g.runs('L0'), first === 'direct' ? 0 : 1);
  assert.equal(g.get(other).run(), 42);
  assert.equal(g.get('direct').core, g.get('L0').core);
  assert.equal(g.get('checked').core, g.get('L3').core);
  assert.equal(g.get(first), original);
  assert.equal(g.runs('expanded'), 1);
  g.set('heap', { stress: true });
  assert.equal(g.get(first).run(), 42);
  assert.equal(g.runs(first), 2);
  assert.equal(g.runs(other), 1);
  assert.equal(g.runs('L3'), 1);
  assert.equal(g.runs('expanded'), 1);
  assert.equal(original.run(), 42);
});

test('Scheme graph invalidates module expansion separately from reading the input file', () => {
  const modules = (n: number) => new Map([['test values', '(define answer ' + n + ')']]);
  const g = compiler('(import (test values)) answer', { modules: modules(1) });
  assert.equal(g.get('checked').run(), 1);
  assert.equal(g.set('modules', modules(2)).get('direct').run(), 2);
  assert.equal(g.runs('forms'), 1);
  assert.equal(g.runs('expanded'), 2);
  assert.equal(g.runs('L3'), 1);
  assert.equal(g.set('file', 'new.scm').get('forms')[0].at, 'new.scm:1:1');
  assert.equal(g.runs('forms'), 2);
  g.set('source', '99');
  assert.equal(g.get('checked').run(), 99);
  assert.equal(g.runs('forms'), 3);
  assert.equal(g.runs('expanded'), 3);
  assert.equal(g.runs('L3'), 2);
});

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

test('Nanopass preserves all triples of reads, writes and captured increments in left-to-right calls', () => {
  // Three positions expose a write between reads. Include repeats to catch
  // duplicated effects. A write also replaces the already evaluated operator.
  const actions = ['read', 'write', 'increment'] as const;
  const expr = {
    read: 'x',
    write: '(begin (set! f (lambda (a b c) #f)) (set! x 8) x)',
    increment: '(increment)',
  };
  const calls: string[] = [], expected: string[] = [];
  for (const a of actions) for (const b of actions) for (const c of actions) {
    calls.push(`(let ((x 0))
      (let ((f (lambda (a b c) (list a b c x)))
            (increment (lambda () (set! x (+ x 1)) x)))
        ((begin (set! x 1) f) ${expr[a]} ${expr[b]} ${expr[c]})))`);
    let x = 1;
    const args = [a, b, c].map(action => {
      if (action === 'write') x = 8;
      if (action === 'increment') x++;
      return x;
    });
    expected.push(`(${args.join(' ')} ${x})`);
  }
  compare(`(list ${calls.join('\n')})`, `(${expected.join(' ')})`);
});

test('Nanopass keeps sibling closures aliased through an escaping factory and separates activations', () => {
  compare(`(define (make n)
    (let ((read-cell (lambda () n))
          (add! (lambda (amount) (set! n (+ n amount)) n)))
      (lambda (write?) (if write? add! read-cell))))
    (let ((a (make 10)) (b (make 30)))
      (let ((read-a (a #f)) (add-a! (a #t)) (n 99))
        (list (read-a) (add-a! 2) ((b #t) (read-a))
              ((a #f)) ((b #f)) n)))`, '(10 12 42 12 42 99)');
});

test('Nanopass reuses earlier operands and repeats later ones after continuation re-entry', () => {
  compare(`(let ((before 0) (after 0) (resume #f))
    (let ((value (list (begin (set! before (+ before 1)) before)
                       (call/cc (lambda (k) (set! resume k) 10))
                       (begin (set! after (+ after 1)) after))))
      (if (< (cadr value) 12)
          (resume (+ (cadr value) 1))
          (list before after value))))`, '(1 3 (1 12 3))');
});
