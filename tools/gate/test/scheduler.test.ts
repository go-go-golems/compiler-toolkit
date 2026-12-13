// scheduler.test.ts — the core, one behaviour at a time, with a hand-cranked clock.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIT, REUSE, SERVING } from '../src/policy.ts';
import { render } from '../src/render.ts';
import { Scheduler } from '../src/scheduler.ts';
import { BLING, Driver, UU, demand, items } from './sched-helpers.ts';

test('evidence: what passed on the same inputs is not run again, item by item', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('torture', 100)] });
  assert.equal(d.started.length, 1);
  d.end(d.started[0]!);
  assert.equal(d.view(a).verdict, 'pass');
  // the same items again: nothing to run, a verdict at once
  const b = d.submit({ demands: [demand('torture', 100)] });
  assert.equal(d.started.length, 1);
  assert.deepEqual([d.view(b).verdict, d.view(b).items.cached, d.view(b).finishedAt], ['pass', 100, d.now]);
  // a wider request runs only the difference
  const c = d.submit({ demands: [demand('torture', 150)] });
  assert.equal(d.started[1]!.items.length, 50);
  assert.deepEqual(d.started[1]!.items.slice(0, 2), ['i101', 'i102']);
  d.end(d.started[1]!);
  assert.deepEqual([d.view(c).items.cached, d.view(c).items.run], [100, 50]);
  // other inputs: all of it
  d.submit({ demands: [demand('torture', 100, { inputs: 'in2' })] });
  assert.equal(d.started[2]!.items.length, 100);
});

test('evidence by tree or by inputs: SERVING keys by tree, REUSE by inputs; a fingerprint ending in ? always by tree', () => {
  const tree = new Driver([UU], SERVING);
  tree.submit({ demands: [demand('torture', 10)], tree: 'A' });
  tree.end(tree.started[0]!);
  tree.submit({ demands: [demand('torture', 10)], tree: 'B' });
  assert.equal(tree.started.length, 2, 'SERVING: another tree runs it again');
  const reuse = new Driver([UU], { ...REUSE, audit: { share: 0, events: [] } });
  reuse.submit({ demands: [demand('torture', 10)], tree: 'A' });
  reuse.end(reuse.started[0]!);
  const b = reuse.submit({ demands: [demand('torture', 10)], tree: 'B' });
  assert.deepEqual([reuse.started.length, reuse.view(b).items.cached], [1, 10], 'REUSE: the same inputs on another tree are proven');
  reuse.submit({ demands: [demand('torture', 10, { inputs: 'in1?' })], tree: 'A' });
  reuse.end(reuse.started[1]!);
  reuse.submit({ demands: [demand('torture', 10, { inputs: 'in1?' })], tree: 'B' });
  assert.equal(reuse.started.length, 3, 'a fingerprint that misses a part is not compared across trees');
});

test('evidence older than evidenceMaxAgeMs (7 days) is not used', () => {
  const d = new Driver([UU]);
  d.submit({ demands: [demand('torture', 10)] });
  d.end(d.started[0]!);
  d.tick(7 * 24 * 3600_000);
  const fresh = d.submit({ demands: [demand('torture', 10)] });
  assert.equal(d.view(fresh).items.cached, 10, 'seven days old: still used');
  d.tick(1);
  d.submit({ demands: [demand('torture', 10)] });
  assert.equal(d.started.length, 2, 'older: run again');
});

test('the audit: a pr re-runs 5% (at least one) of the required items it would take from another tree\'s evidence; a disagreement fails it and drops the evidence', () => {
  assert.deepEqual(AUDIT, { share: 0.05, events: ['pr'] });
  const d = new Driver([UU], REUSE);
  let k = 0;
  d.sched.random = () => ((k = (k * 7 + 3) % 100) / 100);
  d.submit({ demands: [demand('torture', 100), demand('spec', 3)], tree: 'A' });
  for (const j of [...d.started]) d.end(j);
  // the same tree: nothing is audited; a checkpoint is not audited; recommended items are not
  const same = d.submit({ demands: [demand('torture', 100), demand('spec', 3)], tree: 'A', event: 'pr' });
  assert.deepEqual([d.view(same).audit, d.started.length], [undefined, 2]);
  d.submit({ demands: [demand('torture', 100)], tree: 'B' });
  assert.equal(d.started.length, 2);
  const rec = d.submit({ demands: [demand('spec', 3, { strength: 'recommended' })], tree: 'B', event: 'pr', task: 'rec' });
  assert.equal(d.view(rec).audit, undefined);
  // a pr on tree B: 5 of the 103 items run again (round(5.15)); they pass
  const pr = d.submit({ demands: [demand('torture', 100), demand('spec', 3)], tree: 'B', event: 'pr', task: 'pr' });
  const audited = d.started.slice(2).flatMap(j => j.items);
  assert.equal(audited.length, 5);
  for (const j of d.started.slice(2)) d.end(j);
  assert.deepEqual([d.view(pr).verdict, d.view(pr).audit?.checked, d.view(pr).audit?.disagreed, d.view(pr).items.cached], ['pass', 5, [], 98]);
  // tree C: the audited items fail there: the request fails, says why, and the evidence is gone
  const bad = d.submit({ demands: [demand('torture', 100)], tree: 'C', event: 'pr', task: 'bad' });
  const jobs = d.started.slice(-d.queued().length - d.running().length);
  for (const j of jobs) d.end(j, () => 'fail');
  const v = d.view(bad);
  assert.equal(v.verdict, 'fail');
  assert.ok(v.audit!.disagreed.length >= 1 && v.audit!.disagreed.every(f => /^audit: j\d+ proved it on [AB], with the same inputs; here it is fail$/.test(f.note!)), JSON.stringify(v.audit));
  assert.equal(d.sched.stats.disagreements, v.audit!.disagreed.length);
  d.submit({ demands: [demand('torture', 100)], tree: 'C', task: 'again' });
  assert.equal(d.started.at(-1)!.items.length, 100, 'no evidence left for that work');
});

test('evidence: a failed item is not evidence, and fails the request', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('torture', 10)] });
  d.end(d.started[0]!, it => (it === 'i3' ? 'fail' : 'pass'));
  assert.equal(d.view(a).verdict, 'fail');
  assert.deepEqual(d.view(a).failures.map(f => [f.item, f.outcome]), [['i3', 'fail']]);
  d.submit({ demands: [demand('torture', 10)] });
  assert.deepEqual(d.started[1]!.items, ['i3']);
});

test('suite-level evidence (today): reused only when every item of the demand is known', () => {
  const d = new Driver([UU], { itemEvidence: false });
  d.submit({ demands: [demand('torture', 100)] });
  d.end(d.started[0]!);
  d.submit({ demands: [demand('torture', 150)] });
  assert.equal(d.started[1]!.items.length, 150);
});

test('sharing: a second request waits for the job the first one started, and both pay', () => {
  const d = new Driver();
  const a = d.submit({ requester: 'ada', demands: [demand('torture', 100)] });
  d.tick(5_000);
  const b = d.submit({ requester: 'bo', tree: 'U', demands: [demand('torture', 60), demand('spec', 5)] });
  assert.equal(d.started.length, 2, 'only the spec job is new');
  assert.deepEqual([d.view(b).items.pending, d.view(b).savedMs], [65, 60_000]);
  d.tick(100_000);
  d.end(d.started[0]!);
  d.end(d.started[1]!);
  assert.deepEqual([d.view(a).verdict, d.view(b).verdict], ['pass', 'pass']);
  assert.deepEqual([d.view(b).items.shared, d.view(b).items.run], [60, 5]);
  // the shared job: 2 cores for 105 s, half to each; bo's own: 2 cores for 100 s
  const use = d.sched.usageNow(d.now);
  assert.deepEqual([use.get('ada'), use.get('bo')], [105_000, 105_000 + 200_000]);
});

test('sharing: an urgent request takes its part out of a queued job, and does not wait for a long running one', () => {
  const d = new Driver([{ ...UU, cores: 2 }]);
  d.submit({ event: 'campaign', requester: 'fuzz', demands: [demand('other', 5)] }); // takes both cores
  d.submit({ event: 'sweep', requester: 'ada', demands: [demand('torture', 1000)] }); // queued
  const queued = d.queued()[0]!;
  const t = d.submit({ event: 'test', requester: 'bo', demands: [demand('torture', 20)] });
  const carved = d.sched.jobs.get([...d.sched.requests.get(t)!.demands[0]!.awaiting.values()][0]!)!;
  assert.notEqual(carved.id, queued.id);
  assert.deepEqual([carved.items.length, queued.items.length, carved.dependents.length], [20, 980, 2]);
  assert.equal(d.sched.rankOf(carved, d.now), 1, 'it has the rank of the test');
  // a running job with a long way to go: quicker to run the 20 again
  const e = new Driver([UU]);
  e.submit({ event: 'sweep', requester: 'ada', demands: [demand('torture', 1000)] });
  e.tick(1_000);
  e.submit({ event: 'test', requester: 'bo', demands: [demand('torture', 20)] });
  assert.equal(e.started.length, 2);
  assert.equal(e.started[1]!.items.length, 20);
});

test('order: rank first; among equals the request with less left; a requester\'s next request behind the others', () => {
  const d = new Driver([{ ...UU, cores: 2 }], { headroom: { share: 0, forRankAtMost: 1, windowMs: 0, fillRankAtLeast: 5 }, preempt: { enabled: false, forRankAtMost: 3, victimsRankAtLeast: 3, afterMs: 0 } });
  d.submit({ requester: 'x', event: 'integrate', demands: [demand('busy', 1)] }); // holds the cores
  d.submit({ requester: 'ada', event: 'integrate', task: 'first', tree: 'A1', demands: [demand('a-long', 100)] });
  d.submit({ requester: 'bo', event: 'integrate', tree: 'B1', demands: [demand('b-short', 10)] });
  d.submit({ requester: 'ada', event: 'integrate', task: 'second', tree: 'A2', demands: [demand('a-second', 1)] });
  d.submit({ requester: 'cy', event: 'test', tree: 'C1', demands: [demand('c-test', 50)] });
  const order: string[] = [];
  for (let k = 0; k < 4; k++) {
    d.end(d.running()[0]!);
    order.push(d.running()[0]!.family);
  }
  assert.deepEqual(order, ['c-test', 'b-short', 'a-long', 'a-second']);
});

test('aging: a job that waits long enough outranks newer urgent work', () => {
  const d = new Driver([{ ...UU, cores: 2 }], { agingMs: 60_000 });
  d.submit({ requester: 'x', event: 'test', demands: [demand('busy', 1)] });
  d.submit({ requester: 'fuzz', event: 'campaign', demands: [demand('csmith', 5)] });
  d.tick(6 * 60_000); // six ranks up
  d.submit({ requester: 'bo', event: 'test', tree: 'B', demands: [demand('late-test', 5)] });
  d.end(d.running()[0]!);
  assert.equal(d.running()[0]!.family, 'csmith');
});

test('backfilling: the first job that cannot start reserves its start', () => {
  const policy = { headroom: { share: 0, forRankAtMost: 1, windowMs: 0, fillRankAtLeast: 5 } };
  const d = new Driver([UU], policy);
  d.submit({ requester: 'x', demands: [demand('a', 50, { cores: 6 }), demand('b', 100, { cores: 4 })] }); // 60 s and 110 s; 2 cores free
  d.submit({ requester: 'y', tree: 'Y', demands: [demand('wide', 10, { cores: 8 })] }); // needs a (6) to end: at 60 s
  assert.match(d.queued()[0]!.blocked!, /waiting for 8 cores on uu, free in about 60 s/);
  d.submit({ requester: 'z', tree: 'Z', demands: [demand('short', 20), demand('long', 200)] }); // 30 s fits before 60 s; 210 s does not
  assert.deepEqual(d.running().map(j => j.family).sort(), ['a', 'b', 'short']);
  assert.match(d.queued().find(j => j.family === 'long')!.blocked!, /would delay j\d+, which starts on uu in about 60 s/);
  // without backfilling the long job takes the cores and the wide one waits on
  const g = new Driver([UU], { ...policy, backfill: false });
  g.submit({ requester: 'x', demands: [demand('a', 50, { cores: 6 }), demand('b', 100, { cores: 4 })] });
  g.submit({ requester: 'y', tree: 'Y', demands: [demand('wide', 10, { cores: 8 })] });
  g.submit({ requester: 'z', tree: 'Z', demands: [demand('long', 200)] });
  assert.ok(g.running().some(j => j.family === 'long'));
});

test('spare cores: long work leaves a sixth of a large host free for urgent work', () => {
  const d = new Driver([UU]);
  d.submit({ event: 'pr', demands: items(6).map(n => demand(`suite-${n}`, 100)) });
  assert.equal(d.running().length, 5, 'ten of twelve cores');
  d.submit({ event: 'test', requester: 'bo', tree: 'B', demands: [demand('quick', 5)] });
  assert.equal(d.running().length, 6);
  // a four-core host keeps none back
  const b = new Driver([BLING]);
  b.submit({ event: 'pr', demands: [demand('one', 10, { arch: 'arm64' }), demand('two', 10, { arch: 'arm64' })] });
  assert.equal(b.running().length, 2);
});

test('preemption: urgent work stops preemptible work after a wait; what was finished is kept', () => {
  const d = new Driver([{ ...UU, cores: 4 }]);
  const sweep = d.submit({ event: 'sweep', demands: [demand('sweep-a', 100, { preemptible: true }), demand('sweep-b', 100, { preemptible: true })] });
  d.tick(30_000);
  d.submit({ event: 'test', requester: 'bo', tree: 'B', demands: [demand('quick', 5)] });
  assert.equal(d.killed.length, 0, 'not at once');
  d.tick(2_000);
  assert.equal(d.killed.length, 1);
  const victim = d.sched.jobs.get(d.killed[0]!)!;
  d.end(victim, Object.fromEntries(items(20).map(it => [it, 'pass' as const])), 'stopped');
  assert.ok(d.running().some(j => j.family === 'quick'));
  const rest = d.sched.jobs.get(victim.replacedBy!)!;
  assert.deepEqual([rest.items.length, rest.items[0], rest.preemptions], [80, 'i21', 1]);
  assert.equal(d.view(sweep).items.run, 20);
  // it is not stopped a second time while another candidate has not been stopped at all
  d.end(d.running().find(j => j.family === 'quick')!);
  assert.equal(d.running().length, 2);
  d.submit({ event: 'test', requester: 'bo', tree: 'B2', demands: [demand('quick', 5, { inputs: 'in2' })] });
  d.tick(2_000);
  assert.notEqual(d.sched.jobs.get(d.killed[1]!)!.family, rest.family);
});

test('supersede: a new request for the same task and event replaces the old one', () => {
  const d = new Driver([{ ...UU, cores: 2 }]);
  const a = d.submit({ event: 'test', tree: 'T1', demands: [demand('one', 10, { inputs: 'a' }), demand('two', 10, { inputs: 'a' })] });
  const b = d.submit({ event: 'test', tree: 'T2', demands: [demand('one', 10, { inputs: 'b' }), demand('two', 10, { inputs: 'a' })] });
  assert.equal(d.view(a).state, 'superseded');
  assert.equal(d.killed.length, 1, 'the running job of the old tree is stopped');
  assert.equal(d.queued().filter(j => j.family === 'two').length, 1, 'the job both wanted is kept');
  d.end(d.killed[0]!, {}, 'stopped');
  for (let k = 0; k < 2; k++) d.end(d.running()[0]!);
  assert.equal(d.view(b).verdict, 'pass');
  // a different task is not replaced
  const c = d.submit({ event: 'test', task: 'other', tree: 'T3', demands: [demand('one', 1, { inputs: 'c' })] });
  const e = d.submit({ event: 'test', task: 'another', tree: 'T4', demands: [demand('one', 1, { inputs: 'd' })] });
  assert.deepEqual([d.view(c).state, d.view(e).state], ['active', 'active']);
  // the new request knows whom it superseded (the server's submit note names them, CTK-033 C2)
  assert.deepEqual(d.sched.requests.get(b)!.supersedes, [a]);
  assert.equal(d.sched.requests.get(e)!.supersedes, undefined);
});

test('supersede: false keeps the older request of the same task and event; both run to their ends (CTK-033 C2)', () => {
  const d = new Driver([{ ...UU, cores: 4 }]);
  const a = d.submit({ event: 'checkpoint', tree: 'T1', demands: [demand('one', 3, { inputs: 'a' })] });
  const b = d.submit({ event: 'checkpoint', tree: 'T2', supersede: false, demands: [demand('one', 3, { inputs: 'b' })] });
  assert.deepEqual([d.view(a).state, d.view(b).state], ['active', 'active']);
  for (let k = 0; k < 10 && d.running().length; k++) d.end(d.running()[0]!);
  assert.deepEqual([d.view(a).verdict, d.view(b).verdict], ['pass', 'pass']);
});

test('budget: recommended work is cut to fit, required work never', () => {
  const d = new Driver([{ ...UU, cores: 2 }]);
  const a = d.submit({ event: 'test', budgetMs: 60_000, demands: [demand('must', 100), demand('nice', 100, { strength: 'recommended' })] });
  assert.equal(d.running()[0]!.items.length, 100, 'the required job is whole, though it alone takes 110 s');
  const nice = d.queued()[0]!;
  assert.equal(nice.items.length, 38, '(60 s x 0.8 - 10 s) / 1 s');
  assert.equal(d.view(a).items.deferred, 62);
  // by the time the cores are free the budget is over: the rest is deferred too, and the request ends
  d.tick(110_000);
  d.end(d.running()[0]!);
  assert.deepEqual([d.view(a).verdict, d.view(a).items.deferred, d.view(a).items.run], ['pass', 100, 100]);
});

test('stop at the first failure: the rest is not run, and not reported as passed', () => {
  const d = new Driver();
  const a = d.submit({ event: 'test', stopOnFail: true, demands: [demand('quick', 5), demand('slow', 500), demand('later', 5, { cores: 12 })] });
  d.end(d.running().find(j => j.family === 'quick')!, it => (it === 'i2' ? 'fail' : 'pass'));
  assert.equal(d.view(a).verdict, 'fail');
  assert.equal(d.killed.length, 1);
  assert.equal(d.queued().length, 0);
  assert.equal(d.view(a).failures.filter(f => f.outcome === 'not-run').length, 505);
});

test('confirmation: a failure that passes on a second run is flaky, and is never evidence', () => {
  const d = new Driver();
  const a = d.submit({ confirmFailures: true, demands: [demand('spec', 10)] });
  d.end(d.started[0]!, it => (it === 'i4' || it === 'i5' ? 'fail' : 'pass'));
  assert.equal(d.view(a).verdict, null, 'no verdict before the second run');
  const again = d.started[1]!;
  assert.deepEqual([again.items, again.confirmOf], [['i4', 'i5'], d.started[0]!.id]);
  d.end(again, it => (it === 'i4' ? 'pass' : 'fail'));
  assert.equal(d.view(a).verdict, 'fail');
  assert.deepEqual(d.view(a).failures.map(f => [f.item, f.outcome]), [['i4', 'flaky'], ['i5', 'fail']]);
  d.submit({ demands: [demand('spec', 10)] });
  assert.deepEqual(d.started[2]!.items, ['i4', 'i5'], 'neither is evidence');
});

test('timeout: stopped, run once more with twice the time, then reported as timed out', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('xz', 20, { timeoutMs: 60_000 })] });
  assert.equal(d.sched.nextWake(d.now), 60_000);
  d.tick(60_000);
  assert.deepEqual(d.killed, [d.started[0]!.id]);
  d.end(d.started[0]!, Object.fromEntries(items(18).map(it => [it, 'pass' as const])), 'stopped');
  const again = d.started[1]!;
  assert.deepEqual([again.items, again.timeoutMs, again.attempt], [['i19', 'i20'], 120_000, 2]);
  d.tick(120_000);
  d.end(again, {}, 'stopped');
  assert.equal(d.view(a).verdict, 'fail');
  assert.deepEqual(d.view(a).failures.map(f => f.outcome), ['timeout', 'timeout']);
  assert.match(d.view(a).failures[0]!.note!, /timed out after 2.0 min on uu, attempt 2/);
});

test('a lost host: its jobs are queued again and wait for it', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('spec', 10, { arch: 'arm64' }), demand('spec', 10)] });
  d.sched.hostLost('bling', d.now);
  d.tick();
  assert.equal(d.view(a).items.pending, 20);
  assert.match(d.sched.explain(a, d.now).join('\n'), /spec @arm64, 10 items: queued 0 s, rank 2: bling unreachable/);
  d.end(d.running()[0]!);
  assert.equal(d.view(a).verdict, null, 'no verdict while the arm64 half is owed');
  d.sched.hostBack('bling', d.now);
  d.tick();
  d.end(d.running()[0]!);
  assert.equal(d.view(a).verdict, 'pass');
});

test('nowhere to run: incomplete at once, with the reason', () => {
  const d = new Driver([UU]);
  const a = d.submit({ demands: [demand('spec', 3, { arch: 'arm64' }), demand('roms', 1, { needs: ['data:gb-roms'] })] });
  assert.equal(d.view(a).verdict, 'incomplete');
  assert.deepEqual([...new Set(d.view(a).failures.map(f => f.note))], ['no arm64 host', 'no x64 host has data:gb-roms']);
});

test('an exclusive resource is held by one job at a time', () => {
  const d = new Driver();
  d.submit({ requester: 'gus', demands: [demand('p4', 10, { needs: ['board'], inputs: 'g' })] });
  const b = d.submit({ requester: 'hal', tree: 'H', demands: [demand('p4', 10, { needs: ['board'], inputs: 'h' })] });
  assert.equal(d.running().length, 1);
  assert.match(d.sched.explain(b, d.now)[0]!, /board on uu is held by j\d+/);
  d.end(d.running()[0]!);
  assert.equal(d.running().length, 1);
});

test('a host that fails every job is paused, probed, and costs no job its attempts', () => {
  const d = new Driver([UU], { suspectAfter: 2 });
  const a = d.submit({ demands: [demand('one', 1), demand('two', 1), demand('three', 1)] });
  let died = 0;
  for (; d.running().length; died++) d.end(d.running()[0]!, {}, 'infra', 'ERR_MODULE_NOT_FOUND');
  assert.equal(died, 4, 'the three that had started, and one retried before the host was found out');
  assert.equal(d.queued().length, 3, 'paused: all three wait');
  assert.match(d.sched.explain(a, d.now)[0]!, /uu takes no jobs after infrastructure failures/);
  d.tick(120_000);
  assert.equal(d.running().length, 1, 'one job as a probe');
  d.tick(20_000);
  assert.equal(d.running().length, 3, 'the probe has run long enough: the host is well');
  for (const j of d.running()) d.end(j);
  assert.equal(d.view(a).verdict, 'pass');
});

test('a job that fails on healthy hosts gives up after its retries', () => {
  const d = new Driver([UU], { suspectAfter: 100, maxInfraRetries: 1 });
  const a = d.submit({ demands: [demand('broken', 2)] });
  d.end(d.running()[0]!, {}, 'infra', 'no such file');
  d.end(d.running()[0]!, {}, 'infra', 'no such file');
  assert.equal(d.view(a).verdict, 'incomplete');
  assert.match(d.view(a).failures[0]!.note!, /could not be run: no such file \(2 attempts\)/);
});

test('in order: a job runs after the ones it names, and not at all if they fail', () => {
  const d = new Driver();
  const ok = d.submit({ demands: [demand('build', 3, { label: 'build' }), demand('run', 3, { after: ['build'] })] });
  assert.deepEqual(d.running().map(j => j.family), ['build']);
  d.end(d.running()[0]!);
  assert.deepEqual(d.running().map(j => j.family), ['run']);
  d.end(d.running()[0]!);
  assert.equal(d.view(ok).verdict, 'pass');
  const bad = d.submit({ tree: 'U', demands: [demand('build', 3, { label: 'build', inputs: 'x' }), demand('run', 3, { after: ['build'], inputs: 'x' })] });
  d.end(d.running()[0]!, it => (it === 'i1' ? 'fail' : 'pass'));
  assert.equal(d.running().length, 0);
  assert.deepEqual(d.view(bad).failures.map(f => f.outcome), ['fail', 'not-run', 'not-run', 'not-run']);
  assert.throws(() => d.submit({ demands: [demand('run', 1, { after: ['nothing'] })] }), /is after 'nothing', which no demand of the request is labelled/);
});

test('a deadline reports what is known and leaves the request active', () => {
  const d = new Driver();
  const a = d.submit({ deadlineMs: 30_000, demands: [demand('quick', 5), demand('slow', 500)] });
  d.end(d.running().find(j => j.family === 'quick')!);
  d.tick(30_000);
  const interim = d.reports.at(-1)!;
  assert.deepEqual([interim.interim, interim.verdict, interim.items.run, interim.items.pending], [true, null, 5, 500]);
  d.end(d.running()[0]!);
  assert.equal(d.reports.at(-1)!.verdict, 'pass');
  assert.equal(d.view(a).state, 'done');
});

test('the state is data: a scheduler restored from a snapshot goes on as the old one would', () => {
  const d = new Driver();
  const a = d.submit({ requester: 'ada', demands: [demand('one', 10), demand('two', 10, { arch: 'arm64' }), demand('three', 10, { cores: 12 })] });
  assert.deepEqual(d.running().map(j => j.family), ['one', 'two'], 'three, twelve cores wide, waits for one to end');
  const copy = Scheduler.restore(JSON.parse(JSON.stringify(d.sched.snapshot())));
  for (const s of [d.sched, copy]) {
    for (const j of [...s.jobs.values()].filter(x => x.state === 'running')) s.jobEnded(j.id, { kind: 'done', results: Object.fromEntries(j.items.map(it => [it, 'pass' as const])) }, 50_000);
    const started = s.schedule(50_000);
    assert.deepEqual(started.map(x => x.type === 'start' && x.job.family), ['three']);
    s.jobEnded((started[0] as { job: { id: string } }).job.id, { kind: 'done', results: Object.fromEntries(items(10).map(it => [it, 'pass' as const])) }, 90_000);
    assert.equal(s.view(a).verdict, 'pass');
  }
  assert.deepEqual(copy.view(a), d.sched.view(a));
});

test('a cancelled request is reported: whoever waits for it gets its end', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('one', 10)] });
  const before = d.reports.length;
  d.sched.cancel(a, d.now);
  assert.equal(d.reports.length, before + 1);
  assert.equal(d.reports.at(-1)!.id, a);
  assert.equal(d.reports.at(-1)!.state, 'cancelled');
});

test('prune: old requests go; a job that proved evidence stays until the evidence expires', () => {
  const d = new Driver();
  d.submit({ demands: [demand('one', 10)] });
  const j = d.running()[0]!;
  d.end(j);
  d.tick(3_600_000);
  // the job's item lines are what a request taking its evidence is judged by: it stays, without its dependents
  assert.deepEqual(d.sched.prune(d.now, 600_000), { requests: 1, jobs: 0, evidence: 0 });
  assert.deepEqual(d.sched.jobs.get(j.id)!.dependents, []);
  const b = d.submit({ demands: [demand('one', 10)] });
  assert.equal(d.view(b).items.cached, 10);
  // past the policy's 7 days the evidence goes, and with it the job; the next request runs again
  d.tick(d.sched.policy.evidenceMaxAgeMs);
  assert.deepEqual(d.sched.prune(d.now, 600_000), { requests: 1, jobs: 1, evidence: 10 });
  assert.equal(d.sched.evidence.size, 0);
  const c = d.submit({ demands: [demand('one', 10)] });
  assert.equal(d.view(c).items.cached, 0);
});

test('render: a verdict, what ran, and failures by cause, in a few lines however many items failed', () => {
  const d = new Driver();
  const a = d.submit({ event: 'checkpoint', task: 'c-vla', tree: 'cy.1', demands: [demand('corpus/torture', 500), demand('spec/native', 5, { arch: 'arm64', needs: ['data:nowhere'] })] });
  d.tick(40_000);
  d.end(d.running()[0]!, it => (Number(it.slice(1)) % 5 === 0 ? 'fail' : 'pass'));
  const text = render(d.view(a));
  assert.deepEqual(text, [
    'FAIL after 40 s  checkpoint c-vla on cy.1 (r1)',
    '  505 items run',
    '  corpus/torture @x64: fail: i5, i10, i15, i20, and 96 more',
    '  spec/native @arm64: error (no arm64 host has data:nowhere): i1, i2, i3, i4, and 1 more',
  ]);
});

test('a setup end (a fetch of the tree failed) is the demand\'s error at once: no retry, no drain, the host stays well (CTK-033 B2)', () => {
  const d = new Driver([{ ...UU, cores: 6 }]);
  const a = d.submit({ demands: [demand('x', 1, { inputs: 'a', cores: 1 }), demand('y', 1, { inputs: 'a', cores: 1 }), demand('z', 1, { inputs: 'a', cores: 1 })] });
  const jobs = d.running();
  assert.equal(jobs.length, 3);
  for (const j of jobs) d.end(j, {}, 'setup', `fetch x-data failed on uu (exit 1): Error: ENOTEMPTY`);
  const kinds = d.sched.log.map(l => l.kind);
  assert.ok(!kinds.includes('drain') && !kinds.includes('retry'), kinds.join(' '));
  assert.equal(kinds.filter(k => k === 'setup').length, 3);
  assert.deepEqual(d.view(a).failures.map(f => [f.outcome, f.note]), [0, 1, 2].map(() => ['error', 'fetch x-data failed on uu (exit 1): Error: ENOTEMPTY']));
  assert.equal(d.view(a).verdict, 'incomplete');
  const h = d.sched.hosts.get('uu')!;
  assert.deepEqual([h.infraStreak, h.drainedUntil], [0, 0]);
  // the host takes the next job at once
  d.submit({ task: 'next', demands: [demand('w', 1, { inputs: 'b' })] });
  assert.equal(d.running().length, 1);
  // three infra ends, by contrast, drain it
  for (const j of [...d.running()]) d.end(j, {}, 'infra', 'no tree');
  for (let k = 0; k < 2; k++) for (const j of [...d.running()]) d.end(j, {}, 'infra', 'no tree');
  assert.ok(d.sched.log.some(l => l.kind === 'drain'));
});

test('explain on an ended request points at status for its verdict and never prints the per-item fail (CTK-033 C3)', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('known', 3)] });
  d.end(d.running()[0]!, it => (it === 'i1' ? 'fail' : 'pass'));
  assert.equal(d.view(a).verdict, 'fail');
  const text = d.sched.explain(a, d.now);
  assert.deepEqual(text, [`${a} ended (done); its verdict: npm run gate -- status ${a}`, 'items: 2 passed, 1 did not pass (known failures included: status judges them by their suites)']);
  assert.ok(!text.some(l => /\bfail\b/.test(l)));
});

test('explain on a request whose jobs all run says nothing is blocked and names wait (CTK-033 C7)', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('one', 2)] });
  assert.equal(d.running().length, 1);
  const text = d.sched.explain(a, d.now);
  assert.equal(text.at(-1), `nothing blocked: its jobs are running; npm run gate -- wait ${a}`);
  assert.match(text[0]!, /running on /);
});

test('a job waiting for cores names the cores kept for test work, and says when the jobs holding them have run past their estimates (CTK-033 C9)', () => {
  const d = new Driver([UU]);
  d.submit({ requester: 'x', demands: [demand('a', 10, { cores: 8 })] }); // a checkpoint: 8 of uu's 12, about 20 s
  // a test waits for 6 cores: the 2 kept for test work stay kept (CTK-044: they are lent only while no test waits)
  d.submit({ requester: 't', event: 'test', tree: 'T2', demands: [demand('quick', 5, { cores: 6 })] });
  d.submit({ requester: 'y', tree: 'Y', demands: [demand('wide', 10, { cores: 4 })] }); // 4, and 2 kept for test work
  assert.deepEqual(d.running().map(j => j.family), ['a']);
  const wide = () => d.queued().find(j => j.family === 'wide')!.blocked;
  assert.match(wide()!, /^waiting for 4 cores on uu \(and 2 kept for test work\), free in about 20 s$/);
  d.tick(60_000); // a runs on, 40 s past its estimate
  assert.equal(wide(), 'waiting for 4 cores on uu (and 2 kept for test work); the jobs holding them have run past their estimates');
});

test('kept cores: lent to the first checkpoint in the queue while no test waits, and a test takes them back (CTK-044)', () => {
  const d = new Driver([UU]);
  d.submit({ requester: 'x', demands: [demand('a', 100, { cores: 8 })] }); // a checkpoint: 8 of uu's 12
  const y = d.submit({ requester: 'y', tree: 'Y', demands: [demand('wide', 100, { cores: 4 })] }); // 4 fit only in the 2 kept
  assert.deepEqual(d.running().map(j => j.family).sort(), ['a', 'wide']);
  const wide = d.running().find(j => j.family === 'wide')!;
  assert.equal(wide.borrowed, true);
  assert.ok(d.sched.log.some(l => l.text === `${wide.id} wide starts in the cores kept for test work on uu: lent to ${y}, first in the x64 queue, while no test waits`));
  // nobody else's: a second request waits behind them (it is not the first in the queue when they are lent)
  d.submit({ requester: 'z', tree: 'Z', demands: [demand('more', 5, { cores: 2 })] });
  assert.equal(d.queued().length, 1);
  // a test that comes waits, then stops the job that borrowed them (it keeps what it finished), as it stops preemptible work
  d.submit({ requester: 't', event: 'test', tree: 'T2', demands: [demand('quick', 5, { cores: 2 })] });
  assert.equal(d.killed.length, 0);
  d.tick(2_000);
  assert.deepEqual(d.killed, [wide.id]);
  d.end(wide, { i1: 'pass' }, 'stopped');
  assert.ok(d.running().some(j => j.family === 'quick'));
  // a pull request is not lent them: its jobs are stopped for urgent work anyway (the spare-cores test: 10 of 12)
});

test('elastic: extras go back only for a waiting job that then starts; they grow into what no waiting job can start on (CTK-044)', () => {
  const host = { ...UU, cores: 8 };
  const d = new Driver([host]);
  // an elastic job alone grows to the host's 8
  d.submit({ requester: 'e', demands: [demand('elastic', 40, { cores: 2, upTo: 8, batch: 1 })] });
  const e = d.running()[0]!;
  assert.equal(e.workers, 8);
  // a 7-core job waits: with every extra back it would have 6, so it cannot start; the extras stay (before CTK-044 they
  // were all taken back, and idled)
  d.submit({ requester: 'w', tree: 'W', demands: [demand('seven', 5, { cores: 7 })] });
  assert.equal(e.workers, 8);
  // a 2-core job could start with extras back: it gets them, and starts
  d.submit({ requester: 'v', tree: 'V', demands: [demand('two', 5, { cores: 2 })] });
  assert.ok(d.running().some(j => j.family === 'two'));
  // the 7-core job still cannot start beside the two least: what is free is grown into
  assert.equal(e.workers, 6);
  assert.equal(d.queued().map(j => j.family).join(), 'seven');
});

test('a job that ran to its end without reporting its items: each is an error that says how it ended and its first error line, once per job in the log (CTK-035 item 1)', () => {
  const d = new Driver();
  const a = d.submit({ demands: [demand('bench', 5)] });
  const [j] = d.running();
  d.sched.jobEnded(j!.id, { kind: 'done', results: { i1: 'pass' }, error: 'exited 1', firstError: "TypeError: Cannot read properties of undefined (reading 'tags')" }, d.now);
  const left = d.sched.ledger(a).filter(l => l.outcome !== 'pass');
  assert.equal(left.length, 4);
  for (const l of left) {
    assert.equal(l.outcome, 'error');
    assert.equal(l.note, "did not report: exited 1: TypeError: Cannot read properties of undefined (reading 'tags')");
    assert.deepEqual(l.unreported, { how: 'exited 1', line: "TypeError: Cannot read properties of undefined (reading 'tags')" });
  }
  assert.deepEqual(d.sched.log.filter(l => l.kind === 'unreported').map(l => l.text), [`${j!.id} bench @x64 ended without an outcome for 4 of its 5 items: exited 1: TypeError: Cannot read properties of undefined (reading 'tags')`]);
  // no first line (a tree from before CTK-035, or nothing in the log looks like an error): how it ended
  const b = d.submit({ task: 'b', demands: [demand('other', 2, { inputs: 'b' })] });
  d.sched.jobEnded(d.running()[0]!.id, { kind: 'done', results: {}, error: 'exited 3' }, d.now);
  assert.deepEqual(d.sched.ledger(b).map(l => l.note), ['did not report: exited 3', 'did not report: exited 3']);
});

test('a superseded request names its successor; explain counts no item it never ran as passed; its ledger says not-run, not pending (CTK-035 item 4)', () => {
  const d = new Driver([UU]);
  // G's r1174: a checkpoint of 3310 items, one of which had run when r1221 superseded it
  const a = d.submit({ requester: 'g', task: 't', demands: [demand('spec/native', 3309, { cores: 12 }), demand('first', 1, { cores: 12, inputs: 'f' })] });
  const [j] = d.running();
  d.end(j!);
  d.tick(408_000);
  const b = d.submit({ requester: 'g', task: 't', demands: [demand('other', 1, { inputs: 'o' })] });
  const v = d.view(a);
  assert.deepEqual([v.state, v.supersededBy, v.verdict], ['superseded', b, null]);
  const ran = j!.family === 'first' ? 1 : 3309;
  assert.deepEqual(d.sched.explain(a, d.now), [
    `${a} was superseded by ${b}: its verdict is that one's (npm run gate -- wait ${b})`,
    `items: ${ran} passed, 0 did not pass, ${3310 - ran} not run (it was superseded) (known failures included: status judges them by their suites)`,
  ]);
  const ledger = d.sched.ledger(a);
  assert.ok(!ledger.some(l => l.outcome === 'pending'));
  assert.deepEqual([...new Set(ledger.filter(l => !l.via).map(l => `${l.outcome} ${l.note}`))], [`not-run superseded by ${b}`]);
  // a request superseded before CTK-035 recorded its successor: the successor's `supersedes` names it
  delete (d.sched.requests.get(a) as { supersededBy?: string }).supersededBy;
  assert.equal(d.view(a).supersededBy, b);
  // render (status): the word and the counts when it ended, never FAIL
  const text = render(d.view(a));
  assert.match(text[0]!, new RegExp(`^SUPERSEDED by ${b} after 6\\.8 min  checkpoint t on T \\(${a}\\)$`));
  assert.equal(text[1], `  ${ran} items run, ${3310 - ran} not run (superseded)`);
  // a cancelled one says so the same way
  const c = d.submit({ requester: 'h', task: 'u', demands: [demand('x', 4, { inputs: 'x', cores: 12 })] });
  d.sched.cancel(c, d.now);
  assert.match(render(d.view(c))[0]!, /^CANCELLED after 0\.0 s  checkpoint u on T/);
  assert.deepEqual(d.sched.explain(c, d.now)[0], `${c} was cancelled`);
});

test('forecast: the scheduler run forward on a copy of its state: side by side or one after the other as the packer places them, behind the queue, measured or configured times, blocked, and the real state untouched (CTK-035 item 5)', () => {
  // two demands of 20 s each (10 s fixed, 10 items of 1 s) on uu's 12 cores: two cores each, side by side
  const d = new Driver([UU]);
  const a = d.submit({ requester: 'ada', demands: [demand('x', 10), demand('y', 10, { inputs: 'y' })] });
  const before = JSON.stringify(d.sched.snapshot());
  assert.deepEqual(d.sched.forecast(a, d.now), { remainingMs: 20_000, measured: 0, configured: ['x @x64', 'y @x64'], overrun: false });
  assert.equal(JSON.stringify(d.sched.snapshot()), before, 'a forecast changes nothing of the real state');
  // as wide as the host, one after the other
  const e = new Driver([UU]);
  const w = e.submit({ requester: 'ada', demands: [demand('x', 10, { cores: 12 }), demand('y', 10, { cores: 12, inputs: 'y' })] });
  assert.equal((e.sched.forecast(w, e.now) as { remainingMs: number }).remainingMs, 40_000);
  // behind the queue: a request that arrives while a 110 s job holds the host waits for it
  e.tick(5_000);
  const b = e.submit({ requester: 'bo', tree: 'B', demands: [demand('z', 10, { cores: 12, inputs: 'z' })] });
  const fb = e.sched.forecast(b, e.now) as { remainingMs: number };
  assert.ok(fb.remainingMs > 20_000, `${fb.remainingMs}: it waits for what runs and what is queued ahead`);
  // measured: the history of the family, not its configured time per item
  const h = new Driver([UU]);
  h.sched.history.set('x||x64', { perItemMs: 5_000, n: 3 });
  const m = h.submit({ demands: [demand('x', 10), demand('y', 10, { inputs: 'y' })] });
  assert.deepEqual(h.sched.forecast(m, h.now), { remainingMs: 60_000, measured: 1, configured: ['y @x64'], overrun: false });
  // a job past its estimate: a tenth of its estimate from now, and said so
  h.tick(100_000);
  const late = h.sched.forecast(m, h.now) as { remainingMs: number; overrun: boolean };
  assert.deepEqual([late.remainingMs, late.overrun], [10_000, true]);
  // its jobs can start nowhere: no estimate, and why
  const l = new Driver();
  l.sched.hostLost('bling', l.now);
  const arm = l.submit({ demands: [demand('x', 3, { arch: 'arm64' })] });
  assert.deepEqual(l.sched.forecast(arm, l.now), { blocked: 'x @arm64: bling unreachable' });
  assert.equal(l.sched.forecast('r999', l.now), null);
  // explain says it
  assert.ok(d.sched.explain(a, d.now).includes('expected to end in under a minute (configured times: no run of these suites measured yet), if nothing more urgent arrives'), d.sched.explain(a, d.now).join('\n'));
  // a request not yet submitted, with what is proven taking no time
  const p = new Driver([UU]);
  p.sched.learn(demand('x', 10), 'T');
  assert.equal((p.sched.forecastSpec({ requester: 'c', task: 't', event: 'test', tree: 'T', demands: [demand('x', 10), demand('y', 10, { inputs: 'y', cores: 12 })] }, 0) as { remainingMs: number }).remainingMs, 20_000);
  assert.equal(p.sched.requests.size, 0, 'nothing was submitted to the real scheduler');
});

test('forecast: a few hundred live jobs on two hosts in well under a second (CTK-035 item 5)', () => {
  const d = new Driver();
  for (let k = 0; k < 300; k++) d.submit({ requester: `r${k % 7}`, task: `t${k}`, tree: `T${k}`, event: k % 3 ? 'test' : 'checkpoint', demands: [demand(`f${k % 11}`, 20, { inputs: `i${k}`, arch: k % 4 ? 'x64' : 'arm64' })] });
  const id = [...d.sched.requests.keys()].at(-1)!;
  const t0 = performance.now();
  const f = d.sched.forecast(id, d.now) as { remainingMs: number };
  const ms = performance.now() - t0;
  assert.ok(f.remainingMs > 0, JSON.stringify(f));
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms`);
  if (process.env['CTK_TIMES']) process.stderr.write(`forecast of the last of 300 requests: ${ms.toFixed(1)} ms, ${Math.round(f.remainingMs / 1000)} s ahead\n`);
});

test('partial fingerprints retain the known inputs even on one tree', () => {
  const d = new Driver([UU], REUSE);
  const ask = (inputs: string) => d.submit({ tree: 'A', demands: [demand('spec', 1, { inputs })] });
  ask('first?');
  d.end(d.started[0]!);
  assert.equal(d.view(ask('first?')).items.cached, 1);
  assert.equal(d.view(ask('second?')).items.cached, 0);
});
