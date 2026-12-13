// cli.test.ts — what the client prints and parses without a server (src/cli.ts): the ledger leads with failures and
// names each item's job; `gate log`'s arguments and text.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowedOf, ledgerLines, logLines, logOptions, serverArgs } from '../src/cli.ts';
import { render } from '../src/render.ts';
import type { LedgerLine, RequestSpec, RequestView } from '../src/types.ts';
import type { Suite } from '../types.ts';
import type { DemandVerdict } from '../src/verdict.ts';

const line = (item: string, outcome: LedgerLine['outcome'], job?: string): LedgerLine => ({ family: 'spec/x', variant: '', arch: 'x64', item, strength: 'required', outcome, ...(job ? { job } : {}) });

test('ledger: failures first, then what could not run, then what is pending; each with its job (CTK-033 C1)', () => {
  const out = ledgerLines([line('p1', 'pending'), line('e1', 'error', 'j2'), line('ok', 'pass', 'j1'), line('f1', 'fail', 'j1'), line('n1', 'not-run'), line('f2', 'timeout', 'j3')], [], 50, 'r7');
  assert.deepEqual(out.slice(1, 6).map(l => l.trim().split(/\s+/)[0]), ['fail', 'timeout', 'error', 'not-run', 'pending']);
  assert.match(out[1]!, /f1 +\[j1\]/);
  assert.match(out.at(-1)!, /why they failed: npm run gate -- log r7/);
  // nothing failed: no pointer at log
  assert.doesNotMatch(ledgerLines([line('p1', 'pending')], [], 50, 'r7').join('\n'), /gate -- log/);
});

test('ledger and log: items that never ran because their request ended point at no log; three items fold without an ellipsis (CTK-035)', () => {
  const superseded = ['one', 'two', 'three'].map(item => ({ ...line(item, 'not-run'), note: 'superseded by r3' }));
  const out = ledgerLines(superseded, [], 50, 'r1');
  assert.deepEqual(out.slice(1), ['  not-run  spec/x @x64  3 items (one, two, three)  (superseded by r3)']);
  // not run after a job that did not pass: its job's log says why
  assert.match(ledgerLines([{ ...line('n1', 'not-run', 'j4'), note: 'bench, which it runs after, did not pass' }], [], 50, 'r1').at(-1)!, /why they failed: npm run gate -- log r1/);
  const items = ['one', 'two', 'three'].map(item => ({ item, outcome: 'error' as const, error: 'did not report: exited 1' }));
  const log = logLines('r1', [{ suite: 'test/a', arch: 'x64', strength: 'required', job: 'j2', host: 'here', dir: 'gated/jobs/ab-j2', items, log: [] }], [], { here: '/tmp/h' }, false);
  assert.equal(log[1], '  3 items (one, two, three): error: did not report: exited 1');
});

test('log: arguments; a demand by SUITE@ARCH; unknown options refused (CTK-033 C1)', () => {
  assert.deepEqual(logOptions(['r7']), { id: 'r7', opts: {} });
  assert.deepEqual(logOptions(['r7', 'spec/eh@arm64', '--tail', '5', '--item', 'tag', '--job', 'j3']), { id: 'r7', opts: { suite: 'spec/eh', arch: 'arm64', tail: 5, item: 'tag', job: 'j3' } });
  assert.throws(() => logOptions(['r7', '--verbose']), /log: unknown option --verbose/);
  assert.throws(() => logOptions([]), /a request id/);
  assert.throws(() => logOptions(['r7', '--tail', 'x']), /--tail takes a number/);
  const out = logLines('r7', [{ suite: 'spec/x', arch: 'x64', strength: 'required', job: 'j3', host: 'uu', dir: 'gated/jobs/ab-j3', items: [{ item: 'tag', outcome: 'fail', error: 'expected 6' }], log: ['boom'] }], [], { uu: '~/ctk-uu' }, false);
  assert.deepEqual(out, ['r7 spec/x @x64 (job j3 on uu): 1 item did not pass', '  tag: fail: expected 6', '  uu:~/ctk-uu/gated/jobs/ab-j3/log, its last 1 lines:', '    | boom']);
});

test('status: a demand whose suite allows its failures is known failures, never fail; while active they are marked allowed (CTK-033 C3)', () => {
  const view = (state: RequestView['state']): RequestView => ({
    id: 'r9', requester: 'c', task: 't', event: 'checkpoint', tree: 'T', state, verdict: state === 'done' ? 'fail' : null, submittedAt: 0, firstStartAt: 0, finishedAt: state === 'done' ? 1 : null,
    items: { total: 30, cached: 0, shared: 0, run: 30, pending: 0, deferred: 0 }, savedMs: 0,
    failures: [
      ...['a', 'b'].map(item => ({ family: 'realworld/lua', variant: 'engine=native', arch: 'x64' as const, item, outcome: 'fail' as const })),
      { family: 'spec/x', variant: '', arch: 'x64', item: 'z', outcome: 'fail' },
    ],
  });
  const lua = { name: 'realworld/lua/native', failuresAllowed: 'programs it refuses', expect: { k: { min: { x64: 20 } } } } as unknown as Suite;
  const judged = [{ d: { family: 'realworld/lua', variant: 'engine=native', arch: 'x64', suite: lua.name, strength: 'required', items: 30, lines: [], jobs: [] }, suite: lua, by: 'submitted', ok: true, hosts: ['uu'], records: [{ runnerKey: 'k', passed: 28, failed: 2, skipped: 0 }], verdicts: [], missing: 0, deferred: 0 }] as unknown as DemandVerdict[];
  const ended = render(view('done'), { allowed: allowedOf(judged, false) });
  assert.ok(!ended.some(l => l.includes('realworld/lua') && /: fail/.test(l)), ended.join('\n'));
  assert.ok(ended.includes('  realworld/lua engine=native @x64: 2 known failures (allowed; 28 passed, at least 20 required)'), ended.join('\n'));
  assert.ok(ended.includes('  spec/x @x64: fail: z'), 'a suite that allows nothing still fails');
  const active = render(view('active'), { allowed: allowedOf(judged, true) });
  assert.ok(active.includes('  realworld/lua engine=native @x64: fail (allowed): a, b'), active.join('\n'));
});

test('server commands take only their own options: anything else is a usage error that names what they take (CTK-033 C5)', () => {
  assert.throws(() => serverArgs('wait', ['r766', '--detach']), { message: 'wait: unknown option --detach (wait takes --json FILE, --as-configured; to submit without waiting, pass --detach to the event)' });
  assert.throws(() => serverArgs('ledger', ['r929', '--verbose']), /^Error: ledger: unknown option --verbose \(ledger takes no options; a job's log and its failing items' errors: npm run gate -- log ID\)$/);
  assert.throws(() => serverArgs('wait', ['r1', '--json']), /wait: --json needs a value/);
  assert.throws(() => serverArgs('hosts', ['uu']), /hosts: takes no arguments, not uu/);
  assert.deepEqual(serverArgs('wait', ['r1', '--json', 'f.json', 'r2', '--as-configured']), { ids: ['r1', 'r2'], json: 'f.json', asConfigured: true });
  assert.deepEqual(serverArgs('explain', ['r859']).ids, ['r859']);
  assert.throws(() => serverArgs('log', ['r1', '--verbose']), /log: unknown option --verbose/);
  assert.deepEqual(serverArgs('cancel', ['r7', '--force']), { ids: ['r7'], asConfigured: false, force: true });
});

test('an active request\'s status names wait; an ended one does not (CTK-033 C7)', () => {
  const v = (state: RequestView['state']): RequestView => ({
    id: 'r617', requester: 'c', task: 't', event: 'checkpoint', tree: 'T', state, verdict: state === 'done' ? 'pass' : null, submittedAt: 0, firstStartAt: 0, finishedAt: state === 'done' ? 1 : null,
    items: { total: 3, cached: 0, shared: 0, run: 3, pending: state === 'done' ? 0 : 3, deferred: 0 }, savedMs: 0, failures: [],
  });
  assert.equal(render(v('active')).at(-1), '  (npm run gate -- wait r617: returns with the verdict; progress every minute)');
  assert.ok(!render(v('done')).some(l => l.includes('gate -- wait')));
});

test('ledger: a job that did not report is one line with its cause and its log; root causes before consequences; the limit counts lines (CTK-035 item 1)', () => {
  const u = { how: 'exited 1', line: "TypeError: Cannot read properties of undefined (reading 'tags')" };
  const dead = (arch: 'x64' | 'arm64', job: string): LedgerLine[] => Array.from({ length: 169 }, (_, k) => ({ family: 'bench', variant: '', arch, item: `clang/k${k}`, strength: 'required', outcome: 'error', job, note: `did not report: ${u.how}: ${u.line}`, unreported: u }));
  const ledger: LedgerLine[] = [
    ...Array.from({ length: 20 }, (_, k): LedgerLine => ({ family: 'spec/eh', variant: '', arch: 'x64', item: `t${k}`, strength: 'required', outcome: 'not-run', note: 'bench, which it runs after, did not pass' })),
    ...dead('x64', 'j1160'),
    ...dead('arm64', 'j1161'),
    ...Array.from({ length: 5 }, (_, k) => line(`v2/binary.wast#${k}`, 'fail', 'j1155')),
    line('ok', 'pass', 'j1155'),
  ];
  const out = ledgerLines(ledger, [], 20, 'r1150');
  assert.deepEqual(out, [
    'ledger: 364 required items: 1 passed, 0 known failures (suites that allow them), 5 fail, 338 error, 20 not-run; 0 recommended or diagnostic',
    ...[0, 1, 2, 3, 4].map(k => `  fail     spec/x @x64  v2/binary.wast#${k}  [j1155]`),
    "  bench @x64: did not report (169 items): exited 1: TypeError: Cannot read properties of undefined (reading 'tags')  [j1160] npm run gate -- log r1150 --job j1160",
    "  bench @arm64: did not report (169 items): exited 1: TypeError: Cannot read properties of undefined (reading 'tags')  [j1161] npm run gate -- log r1150 --job j1161",
    '  not-run  spec/eh @x64  20 items (t0, t1, t2, …)  (bench, which it runs after, did not pass)',
    '  why they failed: npm run gate -- log r1150 (a job\'s log: --job J)',
  ]);
  // the limit counts lines: what is left is counted in items
  assert.equal(ledgerLines(ledger, [], 6, 'r1150').at(-2), '  … and 189 more items (npm run gate -- ledger r1150)');
  // log: a job's items with one cause are one line, then the end of its log
  const parts = logLines('r1150', [{ suite: 'bench', arch: 'x64', strength: 'required', job: 'j1160', host: 'uu', dir: 'gated/jobs/ab-j1160', items: dead('x64', 'j1160').map(l => ({ item: l.item, outcome: l.outcome, error: l.note! })), log: ["TypeError: Cannot read properties of undefined (reading 'tags')"] }], [], { uu: '~/ctk-uu' }, false);
  assert.deepEqual(parts.slice(0, 2), ['r1150 bench @x64 (job j1160 on uu): 169 items did not pass', "  169 items (clang/k0, clang/k1, clang/k2, …): error: did not report: exited 1: TypeError: Cannot read properties of undefined (reading 'tags')"]);
});

test('log: a job id alone stands for its request\'s log of that job; with --job it is refused (CTK-035 item 3)', () => {
  assert.deepEqual(logOptions(['j1226']), { id: 'j1226', opts: {} });
  assert.deepEqual(logOptions(['j1226', 'spec/eh@x64', '--tail', '5']), { id: 'j1226', opts: { suite: 'spec/eh', arch: 'x64', tail: 5 } });
  assert.throws(() => logOptions(['j1226', '--job', 'j1225']), { message: 'log: j1226 is a job id; give it alone (log j1226), or a request id with --job' });
});

test('status and wait show a superseded request as SUPERSEDED by its successor, with its counts when it ended; never FAIL (CTK-035 item 4)', async () => {
  const { statusLines, verdictLines } = await import('../src/cli.ts');
  const v: RequestView = {
    id: 'r1174', requester: 'g', task: 'ctk-032/g', event: 'checkpoint', tree: 'T', state: 'superseded', supersededBy: 'r1221', verdict: null, submittedAt: 0, firstStartAt: 80_000, finishedAt: 488_000,
    items: { total: 3310, cached: 0, shared: 0, run: 1, pending: 0, deferred: 0 }, savedMs: 0, failures: [],
  };
  // what the client judges of it: every demand short of its items, so `ok` is false
  const judged = [{ d: { family: 'spec/native', variant: '', arch: 'x64', suite: 'spec/native', strength: 'required', items: 3309, lines: [], jobs: [] }, by: 'submitted', ok: false, hosts: [], records: [], verdicts: [], missing: 3309, deferred: 0 }] as unknown as DemandVerdict[];
  const status = statusLines(v, { ok: false, demands: judged });
  assert.deepEqual(status.slice(0, 2), ['SUPERSEDED by r1221 after 8.1 min  checkpoint ctk-032/g on T (r1174)', '  1 items run, 3309 not run (superseded)']);
  assert.ok(!status.some(l => /FAIL|item verdict/.test(l)), status.join('\n'));
  const ledger: LedgerLine[] = [{ family: 'first', variant: '', arch: 'x64', item: 'one', strength: 'required', outcome: 'pass', via: 'run', job: 'j1' }, ...Array.from({ length: 3309 }, (_, k): LedgerLine => ({ family: 'spec/native', variant: '', arch: 'x64', item: `t${k}`, strength: 'required', outcome: 'not-run', note: 'superseded by r1221' }))];
  const wait = verdictLines(v, judged, ledger, null);
  assert.deepEqual(wait, ['SUPERSEDED by r1221  checkpoint ctk-032/g (r1174) on tree T after 8:08: 3310 items, 1 run, 0 shared, 0 already proven, 3309 not run', "  its verdict is r1221's: npm run gate -- wait r1221"]);
  // a failure before it ended is still a finding
  const failed = verdictLines({ ...v, failures: [{ family: 'first', variant: '', arch: 'x64', item: 'one', outcome: 'fail' }] }, judged, [{ ...ledger[0]!, outcome: 'fail' }, ...ledger.slice(1)], null);
  assert.deepEqual(failed.slice(2, 5), ['  before it ended:', 'ledger: 1 required items: 0 passed, 0 known failures (suites that allow them), 1 fail; 0 recommended or diagnostic', '  fail     first @x64  one  [j1]']);
  // a done request is still PASS or FAIL by its suites
  assert.match(statusLines({ ...v, state: 'done', verdict: 'fail', supersededBy: undefined }, { ok: true, demands: [] })[0]!, /^PASS after/);
  // a request narrowed to an architecture says so, in status and in its verdict (CTK-044)
  const x64 = { ...v, state: 'done' as const, verdict: 'pass' as const, supersededBy: undefined, selection: { suites: ['test/apps/js'], arch: 'x64' as const } };
  assert.equal(statusLines(x64, { ok: true, demands: [] })[2], "  narrowed to --suites test/apps/js on x64: part of checkpoint's plan");
  assert.equal(verdictLines(x64, [], [], null)[1], "  narrowed to --suites test/apps/js on x64: part of checkpoint's plan");
});

test('estimates in words: rounded, "about", and what they come from; the submission and wait\'s progress lines (CTK-035 item 5)', async () => {
  const { about, etaText } = await import('../src/render.ts');
  const { progressLine, submittedLine, findingLines, statusLines } = await import('../src/cli.ts');
  assert.deepEqual([20_000, 60_000, 89_000, 4.4 * 60_000, 9.6 * 60_000, 12 * 60_000, 23 * 60_000, 57 * 60_000, 64 * 60_000, 80 * 60_000, 150 * 60_000].map(about), [
    'under a minute', 'about 1 min', 'about 1 min', 'about 4 min', 'about 10 min', 'about 10 min', 'about 25 min', 'about 55 min', 'about 1 h', 'about 1 h 15 min', 'about 2 h 30 min',
  ]);
  const measured = { remainingMs: 4 * 60_000, measured: 9, configured: [], overrun: false };
  assert.equal(etaText(measured), 'about 4 min (measured times)');
  assert.equal(etaText({ ...measured, measured: 0, configured: ['spec/eh @x64'] }), 'about 4 min (configured times: no run of these suites measured yet)');
  assert.equal(etaText({ ...measured, measured: 7, configured: ['a @x64', 'b @arm64'] }), 'about 4 min (measured, and configured for 2 of 9 demands not measured yet)');
  assert.equal(etaText({ ...measured, overrun: true }, ' more'), 'about 4 min more (measured times; some of its jobs have run past their estimates)');
  assert.equal(etaText({ blocked: 'x @arm64: bling unreachable' }), 'no estimate: x @arm64: bling unreachable');
  assert.equal(submittedLine('r1150', { event: 'test', task: 'ctk-032/f' }, { items: 787, eta: measured }), 'submitted r1150: test ctk-032/f: 787 items, expected about 4 min (measured times)');
  assert.equal(submittedLine('r1150', { event: 'test', task: 'ctk-032/f' }, {}), 'submitted r1150: test ctk-032/f', 'a server from before says neither');
  const v: RequestView = { id: 'r1150', requester: 'f', task: 't', event: 'test', tree: 'T', state: 'active', verdict: null, submittedAt: 0, firstStartAt: 0, finishedAt: null, items: { total: 787, cached: 0, shared: 0, run: 444, pending: 343, deferred: 0 }, savedMs: 0, failures: [] };
  assert.equal(progressLine(120_000, v, { ...measured, remainingMs: 2 * 60_000 }), '[2:00] r1150: 444 of 787 items have an outcome; about 2 min more (measured times)');
  assert.equal(progressLine(120_000, v, null), '[2:00] r1150: 444 of 787 items have an outcome');
  v.progress = { running: 2, queued: 3, observed: 11, allowed: [], findings: [{ demand: 0, suite: 'a', arch: 'x64', reason: 'below minimum' }] };
  assert.match(progressLine(120_000, v, null), /444 of 787 items have an outcome; 2 jobs running, 3 queued, 11 provisional/);
  const seen = new Set<string>();
  const first = findingLines(v, seen);
  assert.match(first[0]!, /below minimum/);
  assert.equal(first[1], '  npm run gate -- log r1150 a@x64');
  assert.deepEqual(findingLines(v, seen), []);
  assert.deepEqual(statusLines(v, { ok: true, demands: [] }).slice(-2), first);
});

test('status --head: the requests on this tree by event, newest first; what is proven; what the next event lacks (CTK-035 item 6)', async () => {
  const { headLines, ladderOf } = await import('../src/cli.ts');
  const MIN = 60_000;
  // the configuration's ladder: its test, checkpoint and pr, with who sends each
  const ladder = ladderOf({ test: { sentBy: 'an agent, while iterating' }, checkpoint: { sentBy: 'an agent, at a milestone' }, pr: { sentBy: 'the coordinator' }, timing: { sentBy: 'anyone' } });
  assert.deepEqual(ladder.map(r => r.event), ['test', 'checkpoint', 'pr']);
  const now = 1_000 * MIN;
  const tree = { hash: '77a9965f1112abcd', head: '3c5034f', dirty: true, branch: 'ctk-035/gate-usability' };
  const view = (id: string, event: string, o: Partial<RequestView> & { took?: number; ago?: number; total?: number } = {}): RequestView => {
    const { took = MIN, ago = MIN, total = 787, ...over } = o;
    const finishedAt = over.state === 'active' ? null : now - ago;
    return { id, requester: 'f', task: 't', event: event as RequestView['event'], tree: tree.hash, state: 'done', verdict: 'pass', submittedAt: (finishedAt ?? now) - took, firstStartAt: 0, finishedAt, items: { total, cached: 0, shared: 0, run: total, pending: 0, deferred: 0 }, savedMs: 0, failures: [], ...over };
  };
  const fail = (...names: string[]) => names.map(n => ({ ok: false, d: { suite: n.split(' @')[0], family: n.split(' @')[0], arch: n.split(' @')[1], strength: 'required' } })) as unknown as DemandVerdict[];
  const pass = { ok: true, demands: [] };
  // the design's example (design-doc/01 §7.2), but for the order of the two checkpoints: newest first, as it says
  const lines = headLines(
    tree,
    [
      { v: view('r1162', 'test', { took: 4 * MIN + 18_000, ago: 12 * MIN }), judged: pass, mine: true },
      { v: view('r1150', 'test', { took: 2 * MIN + 7_000, ago: 20 * MIN, verdict: 'fail' }), judged: { ok: false, demands: fail('typecheck/tools/bench @x64', 'bench @x64', 'bench @arm64') }, mine: true },
      { v: view('r1217', 'test', { took: 41_000, ago: 25 * MIN, total: 15, selection: { suites: ['spec/native-eh-g'] } }), judged: pass, mine: true },
      { v: view('r1174', 'checkpoint', { ago: 18 * MIN, total: 3310, state: 'superseded', verdict: null, supersededBy: 'r1221', items: { total: 3310, cached: 0, shared: 0, run: 1, pending: 0, deferred: 0 } }), mine: true },
      { v: view('r1263', 'checkpoint', { took: 3 * MIN, state: 'active', verdict: null, items: { total: 1351, cached: 0, shared: 0, run: 1200, pending: 151, deferred: 0 } }), eta: { remainingMs: 2 * MIN, measured: 4, configured: [], overrun: false }, mine: true },
    ],
    now,
    ladder,
  );
  assert.equal(
    lines.join('\n'),
    [
      'tree 77a9965f1112abcd: HEAD 3c5034f with changes, on ctk-035/gate-usability',
      '  test        PASS        r1162  after 4:18, 787 items; 12 min ago',
      '  test        FAIL        r1150  after 2:07, 787 items; 20 min ago: typecheck/tools/bench @x64, bench @x64, bench @arm64',
      "  test        PASS        r1217  after 0:41, 15 items; 25 min ago (narrowed to --suites spec/native-eh-g: not the event's whole plan)",
      '  checkpoint  RUNNING     r1263  1200 of 1351 items have an outcome; about 2 min more (measured times)',
      '  checkpoint  SUPERSEDED  r1174  by r1221; 18 min ago: 1 of 3310 items run',
      'proven on this tree: test (r1162)',
      'missing: no passing checkpoint on this tree (r1263 is running: npm run gate -- wait r1263; sent by an agent, at a milestone)',
    ].join('\n'),
  );
  // nothing on this tree
  assert.deepEqual(headLines({ ...tree, dirty: false, branch: null }, [], now, ladder), [
    'tree 77a9965f1112abcd: HEAD 3c5034f, on a detached HEAD',
    '  no request ran this tree (the server keeps requests two days after they end)',
    'proven on this tree: nothing',
    'missing: no passing test on this tree (npm run gate -- test; sent by an agent, while iterating)',
  ]);
  // a narrowed test proves nothing; a test whose tree differs only in ttmp/ does
  const narrowed = headLines(tree, [{ v: view('r1', 'test', { selection: { suites: ['a'] } }), judged: pass, mine: true }], now, ladder);
  assert.deepEqual(narrowed.slice(-2), ['proven on this tree: nothing', 'missing: no passing test on this tree (npm run gate -- test; sent by an agent, while iterating)']);
  assert.match(narrowed[1]!, /\(narrowed to --suites a: not the event's whole plan\)$/);
  // so does one narrowed to an architecture (CTK-044)
  const x64 = headLines(tree, [{ v: view('r1', 'test', { selection: { arch: 'x64' } }), judged: pass, mine: true }], now, ladder);
  assert.match(x64[1]!, /\(narrowed to x64: not the event's whole plan\)$/);
  assert.equal(x64.at(-2), 'proven on this tree: nothing');
  const near = headLines(tree, [{ v: view('r2', 'test', { selection: { also: ['x'] } }), judged: pass, mine: true, differs: 'ttmp/' }], now, ladder);
  assert.match(near[1]!, /r2 +after 1:00, 787 items; 1 min ago \(its tree differs only in ttmp\/\)$/);
  assert.equal(near[2], 'proven on this tree: test (r2)', '--also narrows nothing');
  // a passing checkpoint: the pr is next, and who sends it says whose it is
  const cp = headLines(tree, [{ v: view('r3', 'test'), judged: pass, mine: true }, { v: view('r4', 'checkpoint'), judged: pass, mine: true }], now, ladder);
  assert.deepEqual(cp.slice(-2), ['proven on this tree: test (r3), checkpoint (r4)', 'missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)']);
  // a configuration without a checkpoint event: after test comes pr
  const two = headLines(tree, [{ v: view('r7', 'test'), judged: pass, mine: true }], now, ladderOf({ test: { sentBy: 'an agent' }, pr: { sentBy: 'the coordinator' } }));
  assert.equal(two.at(-1), 'missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)');
  // another requester's pr: named, and it is the top of the ladder
  const pr = headLines(tree, [{ v: view('r5', 'pr', { requester: 'coordinator' }), judged: pass, mine: false }], now, ladder);
  assert.match(pr[1]!, /^ {2}pr {10}PASS {8}r5 +after 1:00, 787 items; 1 min ago \(sent by coordinator\)$/);
  assert.deepEqual(pr.slice(-2), ['proven on this tree: pr (r5)', 'missing: nothing: pr passed on this tree (r5)']);
  // planned with another configuration: listed with why, and proves nothing
  const other = headLines(tree, [{ v: view('r8', 'test'), judged: pass, mine: true, differs: 'ttmp/', configNote: "its configuration differs: config 975c76909102, this checkout's 369d821f354b" }], now, ladder);
  assert.match(other[1]!, /\(its tree differs only in ttmp\/; its configuration differs: config 975c76909102, this checkout's 369d821f354b\)$/);
  assert.equal(other.at(-2), 'proven on this tree: nothing');
  // one command's requests (RequestSpec.submission): a pr and the campaign its change reaches prove the pr together
  const sub = (size: number, first?: string): Partial<RequestView> => ({ submission: { event: 'pr', size, ...(first ? { first } : {}) } });
  const both = headLines(tree, [{ v: view('r9', 'test'), judged: pass, mine: true }, { v: view('r10', 'pr', { ...sub(2), took: 2 * MIN }), judged: pass, mine: true }, { v: view('r11', 'campaign', sub(2, 'r10')), judged: pass, mine: true }], now, ladder);
  assert.match(both[2]!, /^ {2}pr {10}PASS {8}r10 .*\(with campaign r11\)$/);
  assert.match(both[3]!, /^ {2}campaign {4}PASS {8}r11 .*\(sent with pr r10\)$/);
  assert.deepEqual(both.slice(-2), ['proven on this tree: test (r9), pr (r10, r11)', 'missing: nothing: pr passed on this tree (r10, r11)']);
  // a submission of two of which one is listed proves nothing (a configuration whose ladder is test, pr)
  const part = headLines(tree, [{ v: view('r9', 'test'), judged: pass, mine: true }, { v: view('r10', 'pr', sub(2)), judged: pass, mine: true }], now, ladderOf({ test: { sentBy: 'an agent' }, pr: { sentBy: 'the coordinator' } }));
  assert.match(part[2]!, /\(1 of its requests not found\)$/);
  assert.deepEqual(part.slice(-2), ['proven on this tree: test (r9)', 'missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)']);
  // a pr whose own request had nothing to run: its campaign alone is the submission
  const alone = headLines(tree, [{ v: view('r12', 'campaign', sub(1)), judged: pass, mine: true }], now, ladder);
  assert.match(alone[1]!, /^ {2}campaign {4}PASS {8}r12 .*\(sent as pr\)$/);
  assert.deepEqual(alone.slice(-2), ['proven on this tree: pr (r12)', 'missing: nothing: pr passed on this tree (r12)']);
  // a request without a submission record whose event plans campaigns (headStatus says so): listed, proves nothing
  const unknown = headLines(tree, [{ v: view('r13', 'pr'), judged: pass, mine: true, submissionNote: 'its submission is not recorded: its campaigns are not known' }], now, ladder);
  assert.match(unknown[1]!, /\(its submission is not recorded: its campaigns are not known\)$/);
  assert.equal(unknown.at(-2), 'proven on this tree: nothing');
  // a FAIL names three failing demands, then how many more
  const many = headLines(tree, [{ v: view('r6', 'test', { verdict: 'fail' }), judged: { ok: false, demands: fail('a @x64', 'b @x64', 'c @x64', 'd @x64', 'e @arm64') }, mine: true }], now, ladder);
  assert.match(many[1]!, /: a @x64, b @x64, c @x64, and 2 more$/);
  // --head takes no ids and no --all
  assert.throws(() => serverArgs('status', ['--head', 'r1']), /--head takes no request ids and no --all/);
  assert.throws(() => serverArgs('status', ['--head', '--all']), /--head takes no request ids/);
  assert.equal(serverArgs('status', ['--head']).head, true);
});

test("submitAll: one command's requests in order, each with its submission: the command's event, how many, the first one's id (CTK-035 item 6)", async () => {
  const { submitAll } = await import('../src/cli.ts');
  const got: RequestSpec[] = [];
  let n = 40;
  const fake = { submitNoted: async (r: RequestSpec) => (got.push(r), { id: `r${++n}`, notes: [] }) };
  const spec = (event: RequestSpec['event'], task: string): RequestSpec => ({ requester: 'a', task, event, tree: '77a9965f1112abcd', demands: [] });
  const seen: string[] = [];
  const ids = await submitAll(fake, 'pr', [spec('pr', 't'), spec('campaign', 't/csmith'), spec('campaign', 't/other')], (r, s) => seen.push(`${s.id} ${r.task}`));
  assert.deepEqual(ids, ['r41', 'r42', 'r43']);
  assert.deepEqual(seen, ['r41 t', 'r42 t/csmith', 'r43 t/other']);
  assert.deepEqual(
    got.map(r => r.submission),
    [
      { event: 'pr', size: 3 },
      { event: 'pr', size: 3, first: 'r41' },
      { event: 'pr', size: 3, first: 'r41' },
    ],
  );
});
