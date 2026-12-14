// Run only through this ticket's bench/timed override. Capture demand cost
// separately from steady-state invocation of an already instantiated module.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compiler as scheme, decode } from '@go-go-golems/ctk-scheme';
import { compiler as elixir, wasmSession } from '@go-go-golems/ctk-elixir/mid';
import { compiler as lisp } from '@go-go-golems/ctk-common-lisp';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const log = row => console.log(JSON.stringify({ commit: process.argv[2], ...row }));
function measure(fn) {
  const start = performance.now();
  const result = fn();
  return [result, performance.now() - start];
}
function demand(g, language, stage, config = {}) {
  const [result, ms] = measure(() => g.get(stage));
  const [again, cacheMs] = measure(() => g.get(stage));
  assert.equal(result, again);
  const runs = Object.fromEntries(g.stages().map(s => [s.name, s.runs]));
  log({ phase: 'demand', language, stage, ...config, ms, cacheMs, runs });
  return result;
}

// One warmup verifies the result before timing. ABBA repeats both orders,
// following CTK-ELIXIR-002. Keep the individual samples, including outliers.
function compare(cases) {
  for (const { run, expected } of cases) assert.deepEqual(run(), expected);
  for (const i of [0, 1, 1, 0, 0, 1, 1, 0]) {
    const { run, expected, stats, ...config } = cases[i];
    const [result, ms] = measure(run);
    assert.deepEqual(result, expected);
    log({ phase: 'invoke', engine: 'WebAssembly', ...config, ms, ...stats() });
  }
}

// Same 4,096 transient pairs and bounded heap as apps/scheme/test/heap.test.ts.
const trips = 4096;
const pressure = `(let loop ((n ${trips}) (last #f))
  (if (= n 0) (car last) (loop (- n 1) (cons n '()))))`;
const sg = scheme(pressure);
demand(sg, 'scheme', 'expanded');
for (const route of ['direct', 'checked']) {
  const cases = [false, true].map(stress => {
    const heap = { stress, heapBytes: 512, rootBytes: 1024 };
    const app = demand(sg.set('heap', heap), 'scheme', route, heap);
    const bytes = app.wasm();
    const { exports: vm } = instantiateWeb(bytes);
    return { language: 'scheme', route, ...heap, trips, wasmBytes: bytes.length,
      run: () => decode(vm.main()), expected: 1,
      stats: () => ({ collections: vm.__collections(), reclaimed: vm.__reclaimed(), copied: vm.__copied() }) };
  });
  compare(cases);
}
assert.equal(sg.runs('expanded'), 1);
assert.equal(sg.runs('L3'), 1);

// Walk has exactly three removable constructors per iteration. Use the same
// trip count as Scheme and a 64-byte semispace as in the Elixir fixture.
const allocation = JSON.parse(readFileSync('apps/elixir/examples/allocation.json', 'utf8'));
const eg = elixir(allocation, { space: 64 });
demand(eg, 'elixir', 'ex');
for (const specialize of [false, true]) {
  eg.set('specialize', specialize);
  const cases = [false, true].map(stress => {
    const heap = { stress, space: 64 };
    const app = demand(eg.set('heap', heap), 'elixir', 'mid', { specialize, ...heap });
    const vm = wasmSession(app);
    return { language: 'elixir', specialize, ...heap, trips, wasmBytes: wasmBinary(app.program).length,
      run: () => vm.run('walk', BigInt(trips), 0n), expected: BigInt(trips * (trips + 1) / 2),
      stats() {
        const stats = vm.statistics();
        assert.equal(stats.sp, 0);
        assert.equal(stats.allocations, specialize ? 0 : trips * 3);
        return stats;
      } };
  });
  compare(cases);
}
assert.equal(eg.runs('ex'), 1);

const cg = lisp('(defun main (n) (multiple-value-bind (x y z) (values n (incf n)) (values x y z n)))');
demand(cg, 'common-lisp', 'resolved');
demand(cg, 'common-lisp', 'layout');
const app = demand(cg, 'common-lisp', 'mid');
const bytes = wasmBinary(app.program);
const { exports: vm } = instantiateWeb(bytes);
const run = () => app.decode(vm.run(...app.encode(9n))).values;
const expected = [9n, 10n, 'NIL', 10n];
assert.deepEqual(run(), expected);
const [result, ms] = measure(() => {
  let values;
  for (let i = 0; i < trips; i++) values = run();
  return values;
});
assert.deepEqual(result, expected);
log({ phase: 'invoke', engine: 'WebAssembly', language: 'common-lisp', trips, wasmBytes: bytes.length, ms });
