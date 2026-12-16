import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const s = new Session(new World(new Heap({ stress, verify: true })));
  t.after(() => s.close());
  const show = printer(s.world);
  const run = (source: string) => s.evaluate(source, 'random-state.lisp').map(x => show.print(x));
  return { s, run };
}

test('the zero counter advances by the SplitMix64 sequence, including when restored from a literal', t => {
  const { s, run } = fixture(t, true);
  const data = run(`
    (defparameter *r* #S(random-state :counter 0))
    (values (random (ash 1 64) *r*) (random (ash 1 64) *r*) (random (ash 1 64) *r*))`);
  assert.deepEqual(data, [0xe220a8397b1dcdafn, 0x6e789e6aa1b965f4n, 0x06c45d188009454fn].map(String));
  s.world.heap.collect();
  assert.deepEqual(run(`
    (let* ((saved (write-to-string *r* :readably t))
           (copy (read-from-string saved)))
      (values (eq (find-class 'random-state) (class-of copy))
              (random-state-p copy)
              (eq *r* copy)
              (= (random (ash 1 128) copy) (random (ash 1 128) *r*))))`),
    ['T', 'T', 'NIL', 'T']);
});

test('copied states agree across word boundaries, rejection paths, float formats and subnormal limits', t => {
  const { run } = fixture(t);
  assert.deepEqual(run(`
    (let* ((a #S(random-state :counter #xffffffffffffffff))
           (b (make-random-state a)))
      (loop for n in (list 1 2 3 (ash 1 64) (1+ (ash 1 64)) (1- (ash 1 129))
                           0.25f0 1.0d0 3.0d0 least-positive-single-float
                           least-positive-double-float most-positive-single-float
                           most-positive-double-float)
            always (let ((x (random n a)) (y (random n b)))
                     (and (eql x y) (<= 0 x) (< x n)
                          (if (integerp n) (integerp x)
                              (eq (type-of n) (type-of x)))))))`), ['T']);
  assert.deepEqual(run(`
    (let ((a (make-random-state)) (x (make-random-state t)))
      (values (not (eq a *random-state*)) (random-state-p x)
              (let ((*random-state* a))
                (let ((b (make-random-state nil)))
                  (= (random 111) (random 111 b))))
              (not (eq a *random-state*))))`), ['T', 'T', 'T', 'T']);
  for (const form of ['(random -2)', '(random 0.0d0)', '(random 1/3)', '(random 4 nil)', '(make-random-state 1)'])
    assert.deepEqual(run('(handler-case ' + form + ' (type-error () :caught))'), [':CAUGHT'], form);
});

test('independent target worlds receive independent random states from a single file', t => {
  const { s } = fixture(t);
  const file = s.compile('(defun sample () (random (ash 1 64) #S(random-state :counter 0)))');
  const a = fixture(t), b = fixture(t);
  a.s.load(file);
  const first = a.run('(sample)');
  const second = a.run('(sample)');
  assert.notDeepEqual(first, second);
  b.s.load(file);
  assert.deepEqual(b.run('(sample)'), first);
  assert.deepEqual(b.run('(sample)'), second);
});
