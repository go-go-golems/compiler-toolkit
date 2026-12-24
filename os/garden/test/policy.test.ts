import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, garden } from '../src/index.ts';

test('the exact fit distinguishes two versions of the same endpoint', async () => {
  const s = garden(5);
  await s.install('cost remaining <=');
  for (const cost of [4, 5, 6]) await s.request('check', cost);
  await s.install('cost remaining <');
  for (const cost of [4, 5, 6]) await s.request('check', cost);
  const { history, remaining } = s.inspect();
  assert.deepEqual(history.map(x => x.allowed), [true, true, false, true, false, false]);
  assert.deepEqual(history.map(x => x.version), [1, 1, 1, 2, 2, 2]);
  assert.equal(remaining, 5);
});
test('failed and unauthorized installation leave the working program active', async () => {
  const s = garden(1);
  await s.install('0 0 ==');
  await assert.rejects(s.request('install', '0 0 <'), /Authority/);
  await assert.rejects(s.install('cost <'), /two words/);
  assert.equal(s.inspect().version, 1);
  assert.equal((await s.request('spend', 2)).allowed, false);
  assert.equal((await s.request('spend', 1)).remaining, 0);
  await assert.rejects(s.request('spend', -1), /Invalid/);
});
test('unsigned words and predicates stay distinct', () => {
  const p = compilePolicy('cost 4294967295 == remaining 0 == and cost 2 < or');
  assert.equal(p.test(0xffffffff, 0), true);
  assert.equal(p.test(0xffffffff, 1), false);
  assert.equal(p.test(1, 1), true);
  for (const bad of ['cost', '1 1 and', '0 cost == 0 <', 'cost 4294967296 ==', 'loop'])
    assert.throws(() => compilePolicy(bad));
});
