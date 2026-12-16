import '../../../../../../apps/common-lisp/test/heap.test.ts';
import '../../../../../../apps/common-lisp/test/load-time.test.ts';
import '../../../../../../apps/common-lisp/test/unit.test.ts';
import '../../../../../../apps/common-lisp/test/phases.test.ts';

import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';

// A relocated program and its Core form already correspond. Supply the
// verified stage, then exercise explicit recomputation by a graph client.
const g = tk.graph('file stages').node('source', () => 4).node('derived', ['source'], n => n + 1);
g.set('derived', 5);
assert.equal(g.get('derived'), 5);
assert.equal(g.runs('derived'), 0);
g.invalidate('derived');
assert.equal(g.get('derived'), 5);
assert.equal(g.runs('derived'), 1);
console.log('Supplied stage skipped its producer, explicit invalidation ran it once.');
