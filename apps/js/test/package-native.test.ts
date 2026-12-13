import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { compileSource, compileWhole, runWhole, translate } from '../src/index.ts';

function compare(source: string) {
  const { program, refused } = compileSource(source);
  assert.deepEqual(refused, []);
  const { module, skipped } = translate(program);
  assert.deepEqual(skipped, []);
  const p = compileWhole(module, { gc: { interval: 1, verify: true } });
  assert.deepEqual([...p.rejected], []);
  const r = runWhole(p, 'native');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
}

test('zero-delay callbacks retain arguments through GC, support cancellation and enqueue after pending work', () => {
  compare(`
    const schedule = setTimeout;
    const first = schedule(function (a, b) {
      console.log(this === first, a.value + b);
      schedule(() => console.log('nested'));
    }, 0, { value: 3 }, 4);
    const cancelled = schedule(() => console.log('cancelled'));
    schedule(() => console.log('second'));
    clearTimeout(cancelled);
    console.log('sync');
  `);
});

test('handler sees the old double on a failed call and the new integer on a failed coercion', () => {
  compare(`
    function read(x) {
      let delta = 1.5;
      try {
        x();
        delta = 0;
        ++x;
      } catch (e) {}
      return delta;
    }
    function f() {}
    f.valueOf = function () { throw 'coercion'; };
    console.log(read(null), read(f));
  `);
});
