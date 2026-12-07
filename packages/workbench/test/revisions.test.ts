// the compile result's staleness by revision (PR #21 review): an edit made during a compile keeps the result stale
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Revisions } from '@go-go-golems/ctk-workbench';

test('an edit made while a compile runs keeps its result stale; one made before it does not', () => {
  const r = new Revisions();
  assert.equal(r.stale, false);
  r.edit();
  assert.equal(r.stale, true);
  const rev = r.start();
  r.edit(); // during the compile
  r.done(rev);
  assert.equal(r.stale, true, 'the result describes the inputs before the second edit');
  r.done(r.start()); // the next compile, with nothing changing meanwhile
  assert.equal(r.stale, false);
  r.edit();
  r.reset();
  assert.equal(r.stale, false);
});
