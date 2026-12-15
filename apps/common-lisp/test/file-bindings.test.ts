import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Readtable, Session, World, printer, reader } from '../src/index.ts';

function fixture() {
  const w = new World(new Heap({ stress: true, verify: true })), s = new Session(w);
  const output = printer(w);
  const run = (source: string) => s.evaluate(source).map(word => output.print(word));
  return { w, s, run };
}

test('host and Lisp readtable selection agree, including destructive copy and explicit reader selection', () => {
  const { w, s, run } = fixture();
  try {
    const a = w.readtable;
    a.macro('!', () => w.t);
    assert.deepEqual(run(`
      (defparameter *saved* *readtable*)
      (setq *readtable* (copy-readtable))
      (values ! (readtablep *readtable*) (typep *readtable* 'readtable)
              (eq *saved* *readtable*) (readtable-case *readtable*))`), ['T', 'T', 'T', 'NIL', ':UPCASE']);
    assert.notEqual(a, w.readtable);
    assert.deepEqual(run(`
      (values (eq *readtable* (copy-readtable nil *readtable*))
              (readtablep nil)
              (let ((*readtable* (copy-readtable)))
                (setf (readtable-case *readtable*) :preserve)
                (readtable-case (copy-readtable)))
              (readtable-case *readtable*))`), ['T', 'NIL', ':PRESERVE', ':UPCASE']);
    assert.equal(w.readtable.entry('!'), undefined);
    assert.deepEqual(run('(setq *readtable* *saved*) !'), ['T']);
    assert.equal(w.readtable, a);
    w.readtable = new Readtable().case('preserve');
    assert.deepEqual(run('(READTABLE-CASE *READTABLE*)'), [':PRESERVE']);
    const input = reader(w, 'Fresh').using(a);
    try { assert.equal(w.symbol(input.read()!.value).name, 'FRESH'); }
    finally { input.close(); }
  } finally { s.close(); }
});

test('file binding retains a replaced table during reading and restores the caller in either world', () => {
  const compiler = fixture(), target = fixture();
  try {
    const before = compiler.w.readtable, after = target.w.readtable;
    const file = compiler.s.compile(`
      (eval-when (:compile-toplevel :load-toplevel)
        (setq *readtable* (copy-readtable nil))
        (setf (readtable-case *readtable*) :preserve))
      (LET ((VALUE (LIST 1 2 3))) (LENGTH VALUE))
      (VALUES (SYMBOL-NAME 'Mixed) (READTABLE-CASE *READTABLE*))`);
    assert.equal(compiler.w.readtable, before);
    compiler.s.close();
    const values = target.s.load(file), output = printer(target.w);
    assert.deepEqual(values.map(word => output.print(word)), ['"Mixed"', ':PRESERVE']);
    assert.equal(target.w.readtable, after);
    assert.deepEqual(target.run("(symbol-name 'Mixed)"), ['"MIXED"']);
  } finally { compiler.s.close(); target.s.close(); }
});

test('a failed compile or load releases file bindings and unreachable syntax tables', () => {
  const { w, s, run } = fixture();
  try {
    const table = w.readtable;
    assert.throws(() => s.compile('(eval-when (:compile-toplevel) (setq *readtable* (copy-readtable))) ('));
    assert.equal(w.readtable, table);
    const broken = s.compile('(setq *readtable* (copy-readtable)) (error "bad load")');
    assert.throws(() => s.load(broken), /bad load/i);
    assert.equal(w.readtable, table);
    const [temporary] = s.evaluate('(copy-readtable)');
    assert.equal(w.heap.alive(temporary), true);
    run('nil');
    w.heap.collect();
    assert.equal(w.heap.alive(temporary), false);
    assert.deepEqual(run('(readtable-case *readtable*)'), [':UPCASE']);
  } finally { s.close(); }
});
