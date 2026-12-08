// cli.test.ts — what the client prints and parses without a server (src/cli.ts): the ledger leads with failures and
// names each item's job; `gate log`'s arguments and text.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ledgerLines, logLines, logOptions } from '../src/cli.ts';
import type { LedgerLine } from '../src/types.ts';

const line = (item: string, outcome: LedgerLine['outcome'], job?: string): LedgerLine => ({ family: 'spec/x', variant: '', arch: 'x64', item, strength: 'required', outcome, ...(job ? { job } : {}) });

test('ledger: failures first, then what could not run, then what is pending; each with its job (CTK-033 C1)', () => {
  const out = ledgerLines([line('p1', 'pending'), line('e1', 'error', 'j2'), line('ok', 'pass', 'j1'), line('f1', 'fail', 'j1'), line('n1', 'not-run'), line('f2', 'timeout', 'j3')], [], [], 50, 'r7');
  assert.deepEqual(out.slice(1, 6).map(l => l.trim().split(/\s+/)[0]), ['fail', 'timeout', 'error', 'not-run', 'pending']);
  assert.match(out[1]!, /f1 +\[j1\]/);
  assert.match(out.at(-1)!, /why they failed: npm run gate -- log r7/);
  // nothing failed: no pointer at log
  assert.doesNotMatch(ledgerLines([line('p1', 'pending')], [], [], 50, 'r7').join('\n'), /gate -- log/);
});

test('log: arguments; a demand by SUITE@ARCH; unknown options refused (CTK-033 C1)', () => {
  assert.deepEqual(logOptions(['r7']), { id: 'r7', opts: {} });
  assert.deepEqual(logOptions(['r7', 'spec/eh@arm64', '--tail', '5', '--item', 'tag', '--job', 'j3']), { id: 'r7', opts: { suite: 'spec/eh', arch: 'arm64', tail: 5, item: 'tag', job: 'j3' } });
  assert.throws(() => logOptions(['r7', '--verbose']), /log: unknown option --verbose/);
  assert.throws(() => logOptions([]), /a request id/);
  assert.throws(() => logOptions(['r7', '--tail', 'x']), /--tail takes a number/);
  const out = logLines('r7', [{ suite: 'spec/x', arch: 'x64', strength: 'required', job: 'j3', host: 'uu', dir: 'gated/jobs/ab-j3', items: [{ item: 'tag', outcome: 'fail', error: 'expected 6' }], log: ['boom'] }], [], [], { uu: '~/ctk-uu' }, false);
  assert.deepEqual(out, ['r7 spec/x @x64 (job j3 on uu): 1 item did not pass', '  tag: fail: expected 6', '  uu:~/ctk-uu/gated/jobs/ab-j3/log, its last 1 lines:', '    | boom']);
});
