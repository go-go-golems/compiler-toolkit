import assert from 'node:assert/strict';
import { fixture } from './20-fixture.mjs';

const name = process.argv[3];
const alex = name === 'alexandria';
const inputs = alex ? ['cl-alexandria','cl-rt'] : ['cl-ppcre'];
fixture(inputs, world => world(({ app, session, show }) => {
  app.observe(e => {
    if (e.outcome !== 'current') console.log('ASDF', e.operation, e.component, e.outcome, e.input, e.output, e.cause);
  });
  let output = '';
  session.output(chunk => { output += chunk; });
  function check(code, expected) {
    const got = show(code);
    console.log(name, code, JSON.stringify(got));
    assert.deepEqual(got, expected);
  }
  try {
    app.load(name);
    if (alex) {
      check('(alexandria:iota 4 :start 3)', ['(3 4 5 6)']);
      check("(alexandria:flatten '(a (b (c d) e)))", ['(A B C D E)']);
      check("(alexandria:mean '(1 2 4))", ['7/3']);
      app.perform('test-op', name);
      const starts = [...output.matchAll(/Doing\s+(\d+)\s+pending tests?\s+of\s+(\d+)\s+tests total/g)];
      const ends = [...output.matchAll(/No (?:tests failed|unexpected failures)\./g)];
      console.log('RT', starts.map(([_, ran, total]) => [ran, total]), ends.length, 'passes');
      assert.equal(starts.length, 2);
      assert.equal(ends.length, 2);
      // 250 registered tests in this pin. GAUSSIAN-RANDOM.2 is #+SBCL.
      for (const [, ran, total] of starts) assert.deepEqual([ran, total], ['250','250']);
      assert.equal(output.match(/No tests failed\./g)?.length, 2);
      assert.ok(app.actions().describe().some(e => e.operation === 'test-op' && e.component === 'alexandria/tests' && e.outcome === 'done'));
    } else {
      check('(cl-ppcre:scan "(a+)(b)?" "xxaaab!")', ['2','6','#(2 5)','#(5 6)']);
      check('(cl-ppcre:scan-to-strings "(a+)(b)?" "xxaaa!")', ['"aaa"','#("aaa" NIL)']);
      check(`(let ((scan (cl-ppcre:create-scanner "(a+)(b)?")))
               (list (cl-ppcre:scan scan "a") (cl-ppcre:scan scan "bbaab") (cl-ppcre:scan scan "zzz")))`,
            ['(0 2 NIL)']);
    }
  } finally {
    console.log('Output', output);
  }
}));
