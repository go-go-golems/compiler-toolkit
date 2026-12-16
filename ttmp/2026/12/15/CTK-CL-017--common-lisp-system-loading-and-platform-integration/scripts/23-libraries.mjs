import assert from 'node:assert/strict';
import { native } from '@go-go-golems/ctk-common-lisp';
import { fixture } from './20-fixture.mjs';

const upstream = process.argv.includes('--upstream');
const sweep = process.argv.includes('--sweep');
const fileTests = process.argv.includes('--files');
const testOperation = upstream && !sweep && !fileTests;
const backend = process.argv.includes('--native') ? native((await import('@go-go-golems/ctk-run/window')).nativeWindow) : undefined;

const name = process.argv[3];
const alex = name === 'alexandria';
const inputs = alex ? ['cl-alexandria','cl-rt'] : ['cl-ppcre'];
const port = upstream ? (await import('./12-gray-port.mjs')).grayPort : undefined;
if (upstream) inputs.push('trivial-gray-streams', 'flexi-streams');
fixture(inputs, (world, dir) => {
  port?.(dir);
  world(run);
});

function run({ app, session, show }) {
  app.observe(e => {
    if (e.outcome !== 'current') console.log('ASDF', e.operation, e.component, e.outcome, e.input, e.output, e.cause);
  });
  let output = '';
  session.output(chunk => { output += chunk; process.stdout.write(chunk); });
  app.boot();
  if (backend) session.use(backend);
  function check(code, expected) {
    const got = show(code);
    console.log(name, code, JSON.stringify(got));
    assert.deepEqual(got, expected);
  }
  try {
    // TEST-OP discovers and loads its own dependencies. The independent
    // groups exercise explicit eager loading before calling the suites.
    // The preload study repeats the original two builds before TEST-OP.
    if (!testOperation || process.argv.includes('--preload')) app.load(upstream ? 'cl-ppcre/test' : name);
    const before = session.describe().native.invocations;
    if (testOperation) app.perform('test-op', name);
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
      if (upstream) {
        // Confirm the same binary stream + Gray reader used by DO-TESTS.
        check(`(with-open-file (input "/cl-ppcre/test/perltestdata" :element-type 'flex:octet)
                 (let ((s (flex:make-flexi-stream input :external-format '(:latin-1 :eol-style :lf))))
                   (integerp (first (read s)))))`, ['T']);
        check('cl-ppcre-test::*tests-to-skip*', ['(636 638 662 790 1439)']);
        if (sweep) {
          check('(cl-ppcre-test::test-optimized-test-functions :verbose t)', ['T']);
        } else {
          if (fileTests) {
            check('(cl-ppcre-test::simple-tests)', ['T']);
            check('(cl-ppcre-test::perl-test)', ['T']);
          } else {
            assert.ok(app.actions().describe().some(e => e.operation === 'test-op' && e.component === 'cl-ppcre/test' && e.outcome === 'done'));
            assert.match(output, /Optimized test functions/);
            assert.match(output, /All tests passed\./);
            assert.doesNotMatch(output, /Some tests failed/);
          }
          // The independent SBCL oracle counts exact records for the
          // pinned files. DO-TESTS emits a dot before every tenth READ,
          // including the final attempt to read the end of the file.
          const counts = [
            ['Running tests in file "perltestdata"', 1629, 5],
            ['Simple tests from file "simple"', 80, 0],
          ];
          for (const [title, count, skipped] of counts) {
            const progress = output.split(title)[1]?.match(/^[\s.]*/)?.[0].replace(/\s/g, '');
            assert.equal(progress, '.'.repeat(Math.floor((count + 1) / 10)), title);
            console.log(title, count, 'forms,', skipped, 'upstream skips,', count - skipped, 'checked');
          }
        }
      }
    }
    if (backend) {
      const calls = session.describe().native.invocations - before;
      console.log('Post-load native invocations', calls);
      assert.ok(calls > 0);
    }
  } finally {
    if (backend) console.log('Native execution', session.describe().native);
  }
}
