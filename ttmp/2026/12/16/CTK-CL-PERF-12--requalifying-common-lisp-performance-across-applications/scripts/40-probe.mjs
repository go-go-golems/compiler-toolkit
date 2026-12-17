// This file runs only from an isolated installation, never in a timed worker.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Heap, Session, World } from '@go-go-golems/ctk-common-lisp';
import { serve } from './50-ctk.mjs';
import { observe } from './01-ledger.mjs';

const local = realpathSync(fileURLToPath(new URL('./apps/common-lisp/src/index.ts', import.meta.url)));
assert.equal(realpathSync(fileURLToPath(import.meta.resolve('@go-go-golems/ctk-common-lisp'))), local);

function packets() {
  const heap = new Heap({verify:true}), session = new Session(new World(heap));
  const m = session.machine;
  try {
    assert.deepEqual(session.evaluate('(+)'),[0n]);
    assert.deepEqual(session.evaluate('(values (+ 1 2) (values 3 4))'),[6n,6n]);
    assert.deepEqual(session.evaluate("(multiple-value-call #'values (values) (values 1 2) 3)"),[2n,4n,6n]);
    assert.deepEqual(session.evaluate("(catch 'exit (+ 2 (throw 'exit (values 3 4))))"),[6n,8n]);

    // The actual argument pair has no binding. A synchronous host call can
    // collect before invoking another Lisp closure, then reread the argument.
    session.evaluate('(defun nested-read (pair) (cons 0 nil) (car pair))');
    const nested = session.world.package('COMMON-LISP-USER').find('NESTED-READ');
    let entered = 0;
    m.install('IDENTITY', args => {
      assert.equal(args.length,1);
      const pair = args[0];
      heap.collect();
      assert.equal(heap.kind(pair),'pair');
      const result = m.call(m.fn(nested),args);
      heap.collect();
      assert.equal(heap.get(pair,0),result[0]);
      entered++;
      return result;
    });
    assert.deepEqual(session.evaluate('(identity (cons 42 nil))'),[84n]);
    assert.deepEqual(session.evaluate("(multiple-value-call #'identity (values (cons 43 nil)))"),[86n]);
    assert.equal(entered,2);
    heap.verify();

    // The verifier protects stack depth, not a singleton shape. Exercise
    // the real step method at both opcodes with isolated synthetic frames.
    const choices = [[],[0n],[2n,4n],[,6n]];
    const cases = [[], ...choices.map(a => [a]), ...choices.flatMap(a => choices.map(b => [a,b]))];
    const invoke = m.invoke;
    let count = 0;
    try {
      for (const op of ['call','mvCall']) for (const input of cases) {
        const stack = [[20n],[22n],...input], prefix = stack[0];
        const before = stack.map(packet => packet.slice());
        const expected = input.flat();
        m.invoke = (fn,args) => {
          assert.equal(fn,22n);
          assert.deepEqual(args,expected);
          args.push(24n);
          assert.deepEqual(stack,before);
          return args;
        };
        m.step({ stack },{ op, count:input.length });
        assert.equal(stack[0],prefix);
        assert.deepEqual(stack,[[20n],[...expected,24n]]);
        ++count;
      }
    } finally { m.invoke = invoke; }
    console.log('PACKETS',count,'reentrant',entered,'resolved','apps/common-lisp/src/index.ts');
  } finally { session.close(); }
}

if (process.argv[2] === 'packets') packets();
else {
  assert.deepEqual(process.argv.slice(2),['vm','check']);
  await serve('vm','check',observe);
}
