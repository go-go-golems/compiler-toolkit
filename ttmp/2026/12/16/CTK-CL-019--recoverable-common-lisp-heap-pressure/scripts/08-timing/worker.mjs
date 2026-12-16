import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Heap, Session, World, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [input, version, budget, backend, mode, schedule] = process.argv.slice(2);
const timed = mode !== 'probe', counts = JSON.parse(schedule);
const moduleFile = fileURLToPath(import.meta.resolve('@go-go-golems/ctk-common-lisp'));
assert.equal(realpathSync(moduleFile), realpathSync('apps/common-lisp/src/index.ts'));
assert.equal(process.arch, 'x64');
assert.equal(tk.checks(), false);

// The 8192-word pilot had up to 3549 live words at rest. One 256-pair
// list can exceed half that arena, which triggers the ordinary growth rule.
// Keep that same stable arena. This experiment has no finite budget.
const initialWords = 2 * 8192;
const maxWords = Number.MAX_SAFE_INTEGER;
const h = new Heap({ initialWords, maxWords }), w = new World(h), s = new Session(w);
if (backend === 'native') s.use(native(nativeWindow));
assert.ok(budget === 'unlimited' || budget === 'inert');
const extra = budget === 'inert' ? w.retain(w.nil) : undefined;
const size = 1 << 8, n = h.integer(BigInt(size));
const inputs = Array.from({ length: size }, (_, i) => h.integer(BigInt(i)));
const charge = state => state.usedWords + state.reclaimedWords;
const cpu = () => {
  const { user, system } = process.cpuUsage();
  return user + system;
};
try {
  s.evaluate(readFileSync(input, 'utf8'), '47-input.lisp');
  const info = s.describe();
  assert.equal('recoveryWords' in info, version === 'candidate');
  if (version === 'candidate') assert.equal(info.recoveryWords, 0);
  const cases = backend === 'host' ? [] : ['SUM-KERNEL', 'LIST-KERNEL'];
  if (backend !== 'native') cases.push('CONS'); // Direct primitive, no generated caller.
  for (const name of cases) {
    const direct = name === 'CONS', fn = direct ? w.cl(name) : w.intern(name);
    function run(repetitions, phase) {
      h.collect();
      const before = s.describe();
      let checksum = 0n;
      const startCpu = timed ? cpu() : 0, start = timed ? performance.now() : 0;
      for (let i = 0; i < repetitions; i++) {
        if (!direct) checksum += h.integerValue(s.call(fn, n)[0]);
        else for (const value of inputs) {
          const pair = s.call(fn, value, w.nil)[0];
          checksum += h.integerValue(h.get(pair, 0));
        }
      }
      const wallMs = timed ? performance.now() - start : undefined;
      const cpuUs = timed ? cpu() - startCpu : undefined;
      const after = s.describe();
      const entries = after.native.invocations - before.native.invocations;
      const allocations = after.heap.allocations - before.heap.allocations;
      const words = charge(after.heap) - charge(before.heap);
      const collections = after.heap.collections - before.heap.collections;
      assert.equal(checksum, BigInt(repetitions * size * (size - 1) / 2));
      assert.equal(entries > 0, backend === 'native');
      assert.equal(allocations, name === 'SUM-KERNEL' ? 0 : repetitions * size);
      assert.equal(words, 3 * allocations);
      assert.equal(after.heap.capacityWords, initialWords);
      console.log(JSON.stringify({ version, budget, backend, mode, phase, name, repetitions,
        calls: repetitions * (direct ? size : 1), checksum: Number(checksum), allocations,
        words, collections, entries, node: process.version, capacity: after.heap.capacityWords,
        live: before.heap.usedWords, maxWords, protected: info.recoveryWords, wallMs, cpuUs }));
      return wallMs;
    }
    run(1, 'first');
    if (mode === 'pilot') {
      // At 100 ms, 1 ms of scheduling noise accounts for 1% of the interval.
      for (let reps = 1; run(reps, 'pilot') < 100; reps *= 2) {}
    } else {
      const repetitions = mode === 'probe' ? 1 : counts[name];
      run(repetitions, 'warm');
      // A median of three tolerates one outlying batch. Compare two successive windows.
      for (let i = 1; i <= 6; i++) run(repetitions, `sample-${i}`);
    }
  }
} finally {
  extra?.release();
  s.close();
  assert.equal(s.describe().programs, 0);
}
