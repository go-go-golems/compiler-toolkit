// A narrow experiment on already installed, read-only code. No arbitrary
// provider is memoized. Program ownership comes from Machine.programs.
import assert from 'node:assert/strict';
import { serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-worker.mjs';

const [variant, trial] = process.argv.slice(2);
const check = trial === 'check';
const distinct = words => [...new Set(words)];
const stored = new Map([
  ['js-list', words => words],
  ['js-names', distinct], ['c-names',distinct],
  ['js-packed', words => BigInt64Array.from(distinct(words))],
]);
assert(variant === 'js' || variant === 'c' || stored.has(variant));

function project(session) {
  const encode = stored.get(variant);
  if (!encode) return;
  const heap = session.world.heap;
  let pools = 0, fields = 0, retained = 0;
  for (const owner of session.machine.programs.keys()) {
    const side = heap.metadata.get(owner);
    if (!side) { assert(!heap.alive(owner)); continue; }
    assert.equal(side.retire,undefined);
    const read = side.edges;
    const original = [...read()];
    const names = encode(original);
    ++pools;
    fields += original.length;
    retained += names.length;
    // These are identities, never liveness decisions. Discovery still
    // checks the current metadata table whenever a word is visited.
    side.edges = check ? () => {
      assert.deepEqual(distinct(read()), distinct(names));
      return names;
    } : () => names;
  }
  assert(pools > 0 && fields >= retained && retained > 0);
  return {pools, fields, retained};
}
await serve(variant, trial, project);
