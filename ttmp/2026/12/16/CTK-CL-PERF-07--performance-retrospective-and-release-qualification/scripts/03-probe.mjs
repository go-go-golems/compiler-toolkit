// Independent positive control. This is outside the RT registry and counts.
import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { profile } from './01-stack.mjs';

const s = new Session();
try {
  const { backend, sample } = profile();
  s.use(backend).evaluate('(defun descend (n) (if (< n 1) n (descend (1- n))))');
  s.use();
  const before = s.describe().native;
  assert.deepEqual(s.evaluate('(descend 1)'), [0n]);
  const row = sample(before, s.describe().native);
  assert.ok(row[1] > 0 && row[2] > 0);
  console.log('RECURSION CONTROL', row);
} finally {
  s.close();
}
