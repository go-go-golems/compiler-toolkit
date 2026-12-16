// A narrow experiment on already installed, read-only code. No arbitrary
// provider is memoized. Program ownership comes from Machine.programs.
import assert from 'node:assert/strict';
import { serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-worker.mjs';

const [variant, trial] = process.argv.slice(2);
assert(['js','js-names','c','c-names'].includes(variant));
const check = trial === 'check';

function project(session) {
  if (!variant.endsWith('-names')) return;
  const heap = session.world.heap;
  let pools = 0, fields = 0, retained = 0;
  for (const owner of session.machine.programs.keys()) {
    const side = heap.metadata.get(owner);
    if (!side) { assert(!heap.alive(owner)); continue; }
    assert.equal(side.retire,undefined);
    const read = side.edges;
    const original = [...read()];
    const names = [...new Set(original)];
    ++pools;
    fields += original.length;
    retained += names.length;
    // These are identities, never liveness decisions. Discovery still
    // checks the current metadata table whenever a word is visited.
    side.edges = check ? () => {
      assert.deepEqual([...new Set(read())], names);
      return names;
    } : () => names;
  }
  assert(pools > 0 && fields >= retained && retained > 0);
  return {pools, fields, retained};
}
await serve(variant, trial, project);
