import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, native, Session, World, restore, printer, type Word } from '../src/index.ts';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

// Replay the actual fixture at the capacity its ordinary execution acquired.
// The cap includes the world, all loaded code and the protected allowance.
function bounded(source: string, body: (s: Session, limit: Word) => void) {
  const warm = new Session();
  let maxWords: number;
  try {
    warm.evaluate(source);
    assert.equal(warm.describe().recoveryWords, 0);
    maxWords = warm.describe().heap.capacityWords;
  } finally { warm.close(); }
  const heap = new Heap({ maxWords, verify: true });
  const s = new Session(new World(heap));
  try {
    s.evaluate(source);
    const recovery: number = s.describe().recoveryWords;
    assert.ok(recovery > 0);
    body(s, heap.integer(BigInt(maxWords)));
    assert.ok(heap.collect().capacityWords <= maxWords);
    heap.verify();
  } finally { s.close(); }
  return heap;
}

// Pad inside the protected call after its handlers have been installed.
// The test owner remains live through the handler, cleanup and selected action.
function padding(s: Session) {
  const { world: w } = s, h = w.heap;
  const { heap, recoveryWords } = s.describe();
  let held: ReturnType<World['retain']> | undefined;
  s.platform().install(w.intern('PAD'), 1, ([room]) => {
    const target = heap.maxWords - recoveryWords - Number(h.integerValue(room));
    const words = target - h.collect().usedWords;
    assert.ok(words > 0);
    held = w.retain(h.filled('vector', words - 1, w.nil));
    assert.equal(h.collect().usedWords, target);
    return [w.nil];
  });
  return () => { held?.release(); held = undefined; };
}

test('a live handler and cleanup can allocate and collect at the ordinary heap ceiling', () => {
  bounded(`
    (defparameter *scope* :outer)
    (defparameter *cleaned* nil)
    (defun protected-call ()
      (restart-case
          (let ((*scope* :inner))
            (handler-bind
                ((storage-condition
                   (lambda (c)
                     (let ((value (list *scope* (type-of c))))
                       (collect-here)
                       (invoke-restart 'return-small value)))))
              (unwind-protect
                   (progn (pad 0) (make-array 0))
                (setf *cleaned* (list *scope* :done))
                (collect-here))))
        (return-small (v) (values v *scope* *cleaned*))))`, s => {
    const { world: w } = s, h = w.heap, p = printer(w);
    const release = padding(s);
    let visits = 0;
    s.platform().install(w.intern('COLLECT-HERE'), 0, () => {
      ++visits;
      assert.ok(h.collect().usedWords <= h.describe().maxWords);
      h.verify();
      return [w.nil];
    });
    try {
      const result = s.call(w.intern('PROTECTED-CALL'));
      h.collect();
      assert.deepEqual(result.map(x => p.print(x)), ['(:INNER STORAGE-CONDITION)', ':OUTER', '(:INNER :DONE)']);
      assert.equal(visits, 2);
    } finally { release(); }
  });
});

test('pressure before the callee frame and during a different condition both reach the caller', () => {
  bounded(`
    (defparameter *entered* nil)
    (defun callee (&rest arguments) (setq *entered* t) arguments)
    (defun request (partial)
      (handler-case
          (if partial
              (progn (pad 3) (callee :first :second))
              (progn (pad 0) (car 1)))
        (type-error () :wrong)
        (storage-condition (c) (values (type-of c) *entered*))))`, s => {
    const { world: w } = s;
    const release = padding(s);
    for (const mode of [w.t, w.nil]) {
      try {
        assert.deepEqual(s.call(w.intern('REQUEST'), mode), [w.cl('STORAGE-CONDITION'), w.nil]);
      } finally { release(); }
    }
  });
});

test('two ordinary handler cases resume in one drive and in later submissions', () => {
  bounded(`
    (defparameter *visits* 0)
    (defun twice (n)
      (progn
        (handler-case (make-array n) (storage-condition () (incf *visits*)))
        (handler-case (make-array n) (serious-condition () (incf *visits*)))))`, (s, n) => {
    const w = s.world;
    for (const total of [2n, 4n])
      assert.deepEqual(s.call(w.intern('TWICE'), n), [w.heap.integer(total)]);
  });
});

test('nested pressure during dispatch or pending cleanup does not start another delivery', () => {
  bounded(`
    (defparameter *signals* 0)
    (defparameter *cleanups* 0)
    (defun nested-pressure (n transfer)
      (handler-bind ((storage-condition
                       (lambda (c) (incf *signals*)
                         (if transfer (throw 'out c) (make-array n)))))
        (catch 'out
          (unwind-protect (make-array n)
            (incf *cleanups*)
            (when transfer
              (catch 'local (throw 'local nil))
              (make-array n))))))
    (defun counts () (values *signals* *cleanups*))`, (s, n) => {
    const w = s.world;
    for (const [transfer, count] of [[w.nil, 1n], [w.t, 2n]]) {
      assert.throws(() => s.call(w.intern('NESTED-PRESSURE'), n, transfer), /heap word limit exceeded/);
      assert.deepEqual(s.call(w.intern('COUNTS')), [w.heap.integer(count), w.heap.integer(count)]);
    }
  });
});

test('a direct primitive reaches the debugger while a similarly worded host failure stays a host failure', () => {
  bounded('(defun ordinary () :ok)', (s, n) => {
    const w = s.world, visits: string[] = [];
    s.debug(stop => { visits.push(stop.describe().type); });
    s.platform().install(w.intern('HOST-FAIL'), 0, () => { throw Error('heap word limit exceeded'); });
    assert.throws(() => s.call(w.cl('MAKE-ARRAY'), n), /heap word limit exceeded/);
    assert.throws(() => s.call(w.intern('HOST-FAIL')), /heap word limit exceeded/);
    assert.deepEqual(visits, ['STORAGE-CONDITION']);
    assert.deepEqual(s.call(w.intern('ORDINARY')), [w.keyword('OK')]);
  });
});

test('a valid numeric literal can run out of words without becoming a malformed token', () => {
  bounded(`
    (defun read-protected (text fill)
      (let ((input (make-string-input-stream text)))
        (handler-case
            (progn (when fill (pad 0)) (read input))
          (reader-error (c) (type-of c))
          (storage-condition (c) (type-of c)))))`, s => {
    const { world: w } = s, h = w.heap;
    const release = padding(s), fn = w.intern('READ-PROTECTED');
    const token = '#x1' + '0'.repeat(16 * s.describe().recoveryWords);
    try {
      assert.deepEqual(s.call(fn, h.string(token), w.t), [w.cl('STORAGE-CONDITION')]);
    } finally { release(); }
    assert.deepEqual(s.call(fn, h.string('#xQ'), w.nil), [w.cl('READER-ERROR')]);
    assert.equal(h.integerValue(s.call(fn, h.string(token), w.nil)[0]), 1n << BigInt((token.length - 3) * 4));
  });
});

test('images preserve saved conditions but derive recovery ownership from the destination session', () => {
  bounded(`
    (defparameter *remembered* nil)
    (defun save-condition (n)
      (handler-case (make-array n)
        (storage-condition (c) (setq *remembered* c))))
    (defun remember () *remembered*)
    (defun forget () (setq *remembered* nil))`, (s, n) => {
    const [condition] = s.call(s.world.intern('SAVE-CONDITION'), n);
    s.world.heap.collect();
    assert.ok(s.world.heap.imageLiveness()(condition));
    const bytes = s.image().save();
    const h = new Heap({ maxWords: s.describe().heap.capacityWords, stress: true, verify: true });
    const w = new World(h);
    const target = restore(bytes, undefined, undefined, w);
    let prepared: Word;
    try {
      const [previous] = target.call(w.intern('REMEMBER'));
      h.collect();
      assert.equal(w.types.of(previous), w.cl('STORAGE-CONDITION'));
      [prepared] = target.call(w.intern('SAVE-CONDITION'), h.integer(BigInt(h.describe().maxWords)));
      assert.notEqual(previous, prepared);
      assert.equal(w.types.of(prepared), w.cl('STORAGE-CONDITION'));
      target.call(w.intern('FORGET'));
      h.collect();
      assert.equal(h.imageLiveness()(prepared), false);
      assert.equal(w.types.of(prepared), w.cl('STORAGE-CONDITION'));
    } finally { target.close(); }
    h.collect();
    assert.throws(() => h.kind(prepared), /unknown heap handle/);
  });
});

test('an idle session leaves all remaining words available before and after a failed drive', () => {
  function fill(h: Heap) {
    const { maxWords, usedWords } = h.collect();
    h.filled('vector', maxWords - usedWords - 1, 0n);
    assert.equal(h.describe().usedWords, maxWords);
    h.collect();
  }
  const heap = bounded('(defun attempt (n) (make-array n))', (s, n) => {
    const w = s.world;
    fill(w.heap);
    let visits = 0;
    s.debug(stop => {
      assert.equal(stop.describe().type, 'STORAGE-CONDITION');
      assert.throws(() => s.close(), /cannot close an active session/);
      visits++;
    });
    for (const fn of [w.intern('ATTEMPT'), w.cl('MAKE-ARRAY')]) {
      assert.throws(() => s.call(fn, n), /heap word limit exceeded/);
      fill(w.heap);
    }
    assert.equal(visits, 2);
  });
  fill(heap); // The session has closed. The host still owns the heap.
});

test('the prepared record outlives a replaced result and collecting host disposal, even on error', () => {
  bounded(`(defun refuse (n)
             (handler-case (make-array n) (storage-condition (c) c)))`, (s, n) => {
    const w = s.world, h = w.heap;
    const [condition] = s.call(w.intern('REFUSE'), n);
    const resource = w.intern('RESOURCE'), failure = Error('disposal failed');
    let visits = 0;
    s.platform().install(resource, 0, (_, call) => [call.own(() => {
      visits++;
      assert.throws(() => s.call(resource), /session is closed/);
      h.collect();
      assert.equal(h.imageLiveness()(condition), false);
      assert.equal(w.types.of(condition), w.cl('STORAGE-CONDITION'));
      throw failure;
    }, null)]);
    s.call(resource); // The packet no longer owns the delivered condition.
    assert.throws(() => s.close(), (error: unknown) => error === failure);
    assert.equal(visits, 1);
    h.collect();
    assert.equal(h.alive(condition), false);
  });
});

test('compact allocation exposes the original call before storage recovery and cleanup', () => {
  bounded(`(defparameter *effects* 0)
           (defun tight ()
             (restart-case
               (handler-bind ((storage-condition
                                (lambda (c) (invoke-restart 'limited (type-of c)))))
                 (unwind-protect (progn (pad 0) (descend 3))
                   (incf *effects*)))
               (limited (kind) (values kind *effects*))))`, s => {
    const page = 65536 / BigInt64Array.BYTES_PER_ELEMENT;
    s.use(native(nativeWindow).stack(page))
      .evaluate('(defun descend (n) (if (zerop n) (cons n nil) (+ n (descend (1- n)))))');
    s.use();
    const release = padding(s), p = printer(s.world);
    try {
      const answer = s.call(s.world.intern('TIGHT'));
      assert.deepEqual(answer.map(x => p.print(x)), ['STORAGE-CONDITION', '1']);
      const stats = s.describe().native;
      assert.equal(stats.stackCalls, 3);
      assert.equal(stats.stackServices, 1);
      assert.equal(stats.stackFaults, 1);
      assert.equal(stats.stackPublished, 4);
      assert(stats.stackScans >= 1);
    } finally { release(); }
  });
});
