import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';

// Compare completed work, never elapsed time. Both functions build the sum
// and an ordered list. The DO version uses the usual reversed accumulator.
export const bodies = new Map([
  ['do', `(do ((i 0 (1+ i)) (total 0) (items nil))
               ((>= i n) (values total (nreverse items)))
             (setq total (+ total i))
             (when (oddp i) (push i items)))`],
  ['loop', `(loop for i below n sum i into total
                   when (oddp i) collect i into items
                   finally (return (values total items)))`],
]);

function conses(heap, form) {
  const seen = new Set(), todo = [form];
  while (todo.length) {
    const x = todo.pop();
    if (seen.has(x) || heap.kind(x) !== 'pair') continue;
    seen.add(x);
    todo.push(heap.get(x, 0), heap.get(x, 1));
  }
  return seen.size;
}

function measure(compiler, method, form, sizes) {
  const counts = { method };
  const s = new Session().use({
    compile(graph) {
      const body = graph.get('core').lambdas[0].body;
      if (body.tag === 'defun') counts.code = graph.get('bytecode').functions[body.id].instructions.length;
    },
  });
  const { heap: h, nil } = s.world;
  try {
    const [expanded] = s.evaluate("(macroexpand-1 '" + form + ")");
    counts.expansionCells = conses(h, expanded);
    s.load(compiler.compile('(defun exercise (n) ' + form + ')'));
    assert(counts.code > 0);
    counts.capacity = s.describe().heap.capacityWords;
    const rows = [];
    sizes = [...sizes, 2 * (Math.floor(counts.capacity / 3) + 1)];
    for (const n of sizes) {
      const call = compiler.compile('(exercise ' + n + ')');
      h.collect();
      const before = s.describe();
      const [sum, list] = s.load(call);
      const after = s.describe();
      // Reclaimed storage plus the difference in live footprints includes
      // every allocation in the measured interval, even across collection.
      const words = after.heap.reclaimedWords - before.heap.reclaimedWords + after.heap.usedWords - before.heap.usedWords;
      const result = [];
      for (let rest = list; rest !== nil; rest = h.get(rest, 1))
        result.push(Number(h.integerValue(h.get(rest, 0))));
      assert.equal(h.integerValue(sum), BigInt(n) * BigInt(n - 1) / 2n);
      assert.deepEqual(result, Array.from({ length: Math.floor(n / 2) }, (_, i) => 2 * i + 1));
      rows.push({ n, sum: String(h.integerValue(sum)), length: result.length, words,
        instructions: after.instructions - before.instructions, calls: after.calls - before.calls,
        cells: after.cells - before.cells, allocations: after.heap.allocations - before.heap.allocations,
        collections: after.heap.collections - before.heap.collections });
    }
    return { ...counts, rows };
  } finally { s.close(); }
}

export function compareWork() {
  const compiler = new Session();
  try {
    // Include zero iterations and both paths of the parity test. Then
    // retain enough three-word pairs to exceed a fresh image's capacity.
    const sizes = [0, 1, 2, 3];
    return Array.from(bodies, ([name, body]) => measure(compiler, name, body, sizes));
  } finally { compiler.close(); }
}
