import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Session, native } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';

// Start from exact binary values in the heap. A source literal would
// exercise the reader once before we had a value to compare it against.
function exercise(mode, values) {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-cl-number-files-'));
  const fs = nodeFiles(dir), session = new Session().files(fs), heap = session.world.heap;
  try {
    if (mode === 'native') session.use(native(nativeWindow));
    const [input] = session.evaluate('(defparameter *inputs* (make-array ' + values.length + ')) *inputs*');
    assert.equal(heap.kind(input), 'vector');
    for (const [i, [type, value]] of values.entries()) {
      const x = heap.float(value, type);
      assert.ok(Object.is(heap.floatValue(x), value));
      heap.set(input, i, x);
    }
    for (const format of ['single', 'double']) {
      const [output] = session.evaluate(`(with-standard-io-syntax
        (let ((*read-default-float-format* '` + format + `-float) (*read-eval* nil))
          (with-open-file (out "values.sexp" :direction :output :if-exists :supersede :if-does-not-exist :create)
            (write *inputs* :stream out))
          (with-open-file (in "values.sexp")
            (prog1 (read in) (assert (eq :end (read in nil :end)))))))`);
      assert.equal(heap.kind(output), 'vector');
      assert.equal(heap.length(output), values.length);
      let compared = 0;
      for (const [i, [type, value]] of values.entries()) {
        const x = heap.get(output, i);
        assert.equal(heap.floatFormat(x), type, [mode, format, 'type', i].join(' '));
        assert.equal(heap.floatValue(x), value, [mode, format, 'value', i].join(' '));
        compared++;
      }
      const calls = session.describe().native.invocations;
      assert.equal(calls > 0, mode === 'native');
      console.log(JSON.stringify({ mode, format, compared, calls }));
    }
  } finally {
    session.close();
    fs.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

// Exercise both signs of the first two and final representable values
// at every binary exponent, including subnormal orders. The quantum stops
// shrinking below the least normal exponent. Deduplicate overlapping values
// at the bottom of the subnormal range, then include both signed zeros.
const values = [];
for (const [type, p, min, max] of [['single', 24, -126, 127], ['double', 53, -1022, 1023]]) {
  const positive = new Set();
  for (let e = min - p + 1; e <= max; e++) {
    const first = 2 ** e, unit = 2 ** (Math.max(min, e) - p + 1);
    positive.add(first);
    positive.add(first + unit);
    positive.add(e < min ? 2 * first - unit : first * (2 - 2 ** (1 - p)));
  }
  // CLHS 22.1.3.1.3 defines these fixed/scientific transitions.
  for (const decimal of [1e-3, 1e7]) {
    const nearest = type === 'single' ? Math.fround(decimal) : decimal;
    const unit = 2 ** (Math.floor(Math.log2(nearest)) - p + 1);
    positive.add(nearest - unit);
    positive.add(nearest);
    positive.add(nearest + unit);
  }
  values.push([type, 0], [type, -0]);
  for (const x of positive) values.push([type, x], [type, -x]);
  console.log(JSON.stringify({ type, orders: max - min + p, nonzero: 2 * positive.size, zeros: 2 }));
}

for (const mode of ['vm', 'native']) exercise(mode, values);
