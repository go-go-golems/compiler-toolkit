// A suite's items through its lister (items.ts), and the listers this repository's configuration declares.

import assert from 'node:assert/strict';
import test from 'node:test';
import { listItems } from '../items.ts';
import { SUITES } from './repo.ts';
import type { Suite } from '../types.ts';

const suite = (list?: string[]): Suite => ({
  name: 'x', what: 'x', cwd: '.', argv: [], report: 'records', arch: ['x64'], jobs: 3, minutes: 1, timeout: 1, workspaces: [], expect: {}, tiers: ['full'],
  ...(list ? { list } : {}),
});

test('items: a lister prints one per line, with the placeholders replaced and no GATED_* of the caller; none is one item', async () => {
  const script = 'console.log(["a/1", process.argv[1], process.argv[2], String(process.env.GATED_RESULTS)].join("\\n"))';
  const items = await listItems(suite(['node', '-e', script, '{thirdParty}/c', '{jobs}']), { tree: '.', thirdParty: '/tp', env: { ...process.env, GATED_RESULTS: '/r' } });
  assert.deepEqual(items, ['a/1', '/tp/c', '3', 'undefined']);
  assert.equal(await listItems(suite(), { tree: '.' }), null);
});

test('the suites: every runner that writes item records has a lister, its own --list-items', () => {
  for (const s of SUITES) {
    assert.ok(!s.argv.some(a => a.includes('{records}')), `${s.name}: {records} is gone (GATED_RESULTS)`);
    if (s.report === 'records') assert.equal(s.list?.at(-1), '--list-items', `${s.name} has no lister`);
    else assert.equal(s.list, undefined, `${s.name}: one item, run whole`);
  }
});
