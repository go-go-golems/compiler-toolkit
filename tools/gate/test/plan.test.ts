// plan.test.ts — the planner (CTK-029 design §5): the policy table's rules, the pull requests of 2026-12-07 with their
// expected demand sets, the ledger a `pr` verdict lists, the fingerprints, and `npm run gate -- plan`.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isGit } from '../cache.ts';
import { matches, reachOf } from '../select.ts';
import { EVENTS } from '../types.ts';
import type { Event, EventPolicy } from '../types.ts';
import { catalogue, CONFIG, REPO, SUITES } from './repo.ts';
import { fingerprinter, treeOf } from '../src/inputs.ts';
import { changeOf, defaultFamilies, plan, planTree, render } from '../src/plan.ts';
import type { Change } from '../src/plan.ts';
import { Scheduler } from '../src/scheduler.ts';
import type { HostSpec, RequestSpec } from '../src/types.ts';
import { PR_CASES, pullRequestChanges } from './prs.ts';
import type { PrChanges } from './prs.ts';

const cat = catalogue();
const POLICY = CONFIG.events as Record<Event, EventPolicy>;
const PRS = JSON.parse(readFileSync(new URL('./fixtures/prs-2026-12-07.json', import.meta.url), 'utf8')) as PrChanges[];
const changeFor = (files: string[], roots: PrChanges['roots'] = {}): Change => changeOf(cat, files, new Map(Object.entries(roots)));
const reaches = (change: Change, f: { inputs: Parameters<typeof reachOf>[1] }) => reachOf(change.affected, f.inputs).reached;
const planFor = (event: Event, change: Change, o: Partial<Parameters<typeof plan>[0]> = {}) => plan({ event, change, inputs: () => 'in', tree: 'T', cat, ...o });
const suitesOf = (p: ReturnType<typeof plan>) => p.picks.map(x => x.family.suite!.name).sort();
/** every workspace changed, and a file outside them: the change reaches everything */
const EVERYTHING = changeFor([...cat.workspaces.map(w => `${w.dir}/src/x.ts`), 'package-lock.json']);

// ------------------------------------------------------------------ the table

test('the table has a row for every event, and every pattern in it names a suite', () => {
  assert.deepEqual(Object.keys(POLICY).sort(), [...EVENTS].sort());
  for (const [event, p] of Object.entries(POLICY)) for (const t of p.take) for (const pat of t.suites) assert.ok(SUITES.some(s => matches(s.name, pat)), `${event}: ${pat}`);
});

test('nothing below pr selects every suite, even when the change reaches everything; a table that would is refused', () => {
  const all = defaultFamilies(cat).length;
  for (const event of ['test', 'checkpoint'] as const) {
    assert.equal(POLICY[event].mayTakeEverything, false);
    const p = planFor(event, EVERYTHING);
    const taken = new Set(p.picks.filter(x => !x.family.name.startsWith('typecheck/')).map(x => x.family));
    assert.ok(taken.size < all, `${event}: ${taken.size} of ${all}`);
  }
  // `pr` on the same change takes all of them, required
  assert.equal(planFor('pr', EVERYTHING).picks.filter(x => x.strength === 'required').length, all);
  const greedy: Partial<Record<Event, EventPolicy>> = { ...POLICY, checkpoint: { ...POLICY.checkpoint, take: [...POLICY.checkpoint.take, { suites: ['*'], when: 'reached', strength: 'required', why: 'everything' }] } };
  assert.throws(() => planFor('checkpoint', EVERYTHING, { table: greedy }), /checkpoint selects every suite/);
});

test('slow engines only with --engines', () => {
  const slow = (p: ReturnType<typeof plan>) => p.picks.filter(x => x.family.engine === 'interp' || x.family.engine === 'rv32emu');
  for (const event of EVENTS) assert.deepEqual(slow(planFor(event, EVERYTHING)), [], event);
  const p = planFor('pr', EVERYTHING);
  assert.ok(p.onRequest.includes('corpus/torture/interp') && p.onRequest.includes('spec/rv32-emu'));
  const interp = slow(planFor('pr', EVERYTHING, { engines: ['interp'] }));
  assert.ok(interp.length > 0 && interp.every(x => x.family.engine === 'interp'));
  assert.ok(slow(planFor('sweep', EVERYTHING, { engines: ['rv32emu'] })).some(x => x.family.name === 'spec/rv32-emu'));
});

test('--suites: a suite on request named exactly is taken; a prefix or a glob only filters', () => {
  const c = changeFor(['apps/c/src/x.ts']);
  const torture = (suites: string[], event: Event = 'checkpoint') => suitesOf(planFor(event, c, { suites })).filter(n => n.startsWith('corpus/torture/'));
  // the reviewer's case (PR #28): the interpreter's torture run, by its name, at pr and at checkpoint
  for (const event of ['pr', 'checkpoint'] as const) assert.deepEqual(suitesOf(planFor(event, c, { suites: ['corpus/torture/interp'] })), ['corpus/torture/interp'], event);
  assert.deepEqual(torture(['corpus/torture']), ['corpus/torture/native']);
  assert.deepEqual(torture(['corpus/torture/*']), ['corpus/torture/native']);
  assert.deepEqual(torture(['corpus/torture/interp', 'corpus/torture/rv32emu']), ['corpus/torture/interp', 'corpus/torture/rv32emu']);
  // a name the event's table does not take stays out, and the plan says why
  const t = planFor('test', c, { suites: ['corpus/torture/interp'] });
  assert.deepEqual(suitesOf(t), []);
  assert.ok(t.notes.some(n => n.includes('corpus/torture/interp: named in --suites, but test does not take it')), t.notes.join('\n'));
  // the hint names engines, not the last part of the suites' names (spec/rv32, spec/rt-interp, …)
  const hint = render(planFor('pr', EVERYTHING), POLICY).filter(l => l.includes('left out'));
  assert.deepEqual(hint, [`  left out for their engine (--engines interp,rv32emu): ${planFor('pr', EVERYTHING).onRequest.length} suites`]);
  // what --suites filters out is not counted as left out for its engine
  assert.deepEqual(planFor('checkpoint', c, { suites: ['corpus/torture'] }).onRequest.sort(), ['corpus/torture/interp', 'corpus/torture/rv32emu']);
});

test('each demand says why the planner chose it, in the JSON and in the table', () => {
  const p = planFor('checkpoint', changeFor(['apps/c/src/x.ts']));
  const why = (suite: string) => p.requests[0]!.demands.find(d => d.suite === suite)?.why;
  const rows = POLICY.checkpoint.take;
  assert.equal(why('test/apps/c'), rows.find(t => t.suites.includes('test/*') && t.when === 'own')!.why);
  assert.equal(why('corpus/torture/native'), rows.find(t => t.suites.includes('corpus/*'))!.why);
  const text = render(p, POLICY);
  for (const d of p.requests[0]!.demands) assert.ok(text.includes(`    why: ${d.why}`), d.suite);
  // once per run of demands with the same reason
  assert.equal(text.filter(l => l.startsWith('    why: ')).length, new Set(p.requests[0]!.demands.map(d => d.why)).size);
  const pr = planFor('pr', changeFor(['apps/c/src/x.ts']));
  assert.match(pr.requests.find(r => r.event === 'campaign')!.demands[0]!.why!, /^a campaign the change reaches \(apps\/c\), once at pr$/);
});

test("a workspace's type-check runs beside its tests, at every event that takes them: the tests no longer type-check (CTK-JS-010)", () => {
  const c = changeFor(['apps/query/src/x.ts']);
  for (const event of ['test', 'checkpoint', 'pr'] as const) {
    const required = planFor(event, c).picks.filter(x => x.strength === 'required').map(x => x.family.name);
    assert.ok(required.includes('test/apps/query') && required.includes('typecheck/apps/query'), `${event}: ${required.join(' ')}`);
  }
  // the test suites run the runner per file and checks mode, elastic in batches of one; the type-check runs npm run check
  const t = cat.family('test/apps/query').suite!;
  assert.deepEqual([t.report, t.batch, t.upTo, t.argv.slice(1)], ['records', 1, 16, ['../../tools/gate/node-tests.ts', '--jobs', '{jobs}']]);
  assert.deepEqual(cat.family('typecheck/apps/query').suite!.argv, ['npm', 'run', 'check']);
});

test('Csmith once, at pr, on the final tree; none extra at integrate when every part ran its campaign', () => {
  const c = changeFor(['apps/c/src/x.ts']);
  const campaigns = (p: ReturnType<typeof plan>) => p.requests.filter(r => r.demands.some(d => d.family === 'csmith'));
  for (const event of ['test', 'checkpoint', 'timing', 'sweep'] as const) assert.equal(campaigns(planFor(event, c)).length, 0, event);
  const pr = campaigns(planFor('pr', c));
  assert.equal(pr.length, 1);
  assert.deepEqual([pr[0]!.event, pr[0]!.tree, pr[0]!.demands[0]!.items.length], ['campaign', 'T', 440]);
  // a change that does not reach the C compiler needs no Csmith
  assert.equal(campaigns(planFor('pr', changeFor(['apps/query/src/x.ts']))).length, 0);
  const part = (name: string, campaigned: boolean) => ({ name, inputs: null, campaigned });
  assert.equal(campaigns(planFor('integrate', c, { parts: [part('a', true), part('b', true)] })).length, 0);
  assert.equal(campaigns(planFor('integrate', c, { parts: [part('a', true), part('b', false)] })).length, 1);
  assert.equal(campaigns(planFor('campaign', c, { seeds: 2000 }))[0]!.demands[0]!.items.length, 2000);
});

test('timing: a timed run holding the reserved CPUs, nothing else', () => {
  const p = planFor('timing', changeFor(['tools/bench/bench.ts']), { arch: 'arm64' });
  assert.deepEqual(p.requests.map(r => [r.event, r.demands.map(d => `${d.family}@${d.arch}:${d.needs}`)]), [['timing', ['bench/timed@arm64:timing']]]);
});

test('a pr verdict lists every required item: one a runner skipped is error, never a pass (PR #24\'s Doom smoke)', () => {
  const pr24 = PRS.find(p => p.name === '#24')!;
  const change = changeFor(pr24.files, pr24.roots);
  const spec = planFor('pr', change).requests[0]!;
  const required = spec.demands.filter(d => d.strength === 'required');
  // every suite the change reaches, on every architecture it has, is required
  const reached = defaultFamilies(cat).filter(f => reaches(change, f));
  assert.equal(required.length, reached.reduce((n, f) => n + f.archs.length, 0));
  const data = cat.needs().filter(n => n.startsWith('data:'));
  const hosts: HostSpec[] = [{ name: 'uu', arch: 'x64', cores: 12, data }, { name: 'bling', arch: 'arm64', cores: 4, data }];
  const s = new Scheduler(hosts);
  const id = s.submit({ ...spec, budgetMs: undefined } as RequestSpec, 0);
  for (let now = 1, guard = 0; s.view(id).state === 'active' && guard < 1000; now += 1000, guard++)
    for (const a of s.schedule(now))
      if (a.type === 'start') s.jobEnded(a.job.id, { kind: 'done', results: Object.fromEntries(a.job.items.filter(it => it !== 'realworld/doom/native').map(it => [it, 'pass' as const])) }, now);
  const ledger = s.ledger(id);
  assert.equal(ledger.length, spec.demands.reduce((n, d) => n + d.items.length, 0));
  const doom = ledger.find(l => l.item === 'realworld/doom/native')!;
  assert.deepEqual([doom.strength, doom.outcome], ['required', 'error']);
  assert.ok(ledger.filter(l => l !== doom).every(l => l.outcome === 'pass'));
  assert.equal(s.view(id).verdict, 'incomplete');
});

// ------------------------------------------------------------------ the pull requests of 2026-12-07

/** the planner's `test` and `checkpoint` suites per pull request (t: test/, tc: typecheck/). Since CTK-038 registered
 * apps/js, which depends on the toolkit, mid, the backend and apps/wasm, the cases whose changes reach those take its
 * type-check at `test` and its tests at `checkpoint`, as every other dependent does */
const EXPECTED: Record<string, { test: string; checkpoint: string }> = {
  // a lockfile change reaches every workspace: test type-checks them all and tests only the changed ones
  '#21': {
    test: 'bench ladder/js spec/native t:apps/c t:apps/workbench t:packages/backend t:packages/mid t:packages/workbench t:tools/gate tc:apps/c tc:apps/gb tc:apps/js tc:apps/query tc:apps/tensor tc:apps/typed tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:packages/rv32 tc:packages/toolkit tc:packages/workbench tc:tools/bench tc:tools/bench-js tc:tools/gate',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native ladder/js libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/gb t:apps/js t:apps/query t:apps/tensor t:apps/typed t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:packages/rv32 t:packages/toolkit t:packages/workbench t:tools/bench t:tools/bench-js t:tools/gate tc:apps/c tc:apps/gb tc:apps/js tc:apps/query tc:apps/tensor tc:apps/typed tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:packages/rv32 tc:packages/toolkit tc:packages/workbench tc:tools/bench tc:tools/bench-js tc:tools/gate',
  },
  '#22': {
    test: 'bench ladder/js spec/native t:apps/c t:packages/backend t:packages/mid t:tools/bench t:tools/gate tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js tc:tools/gate',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native ladder/js libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/js t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:tools/bench t:tools/bench-js t:tools/gate tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js tc:tools/gate',
  },
  // Doom's runs are in its checkpoint (realworld/doom/native), and its pr's ledger names them
  '#24': {
    test: 'bench ladder/js spec/native t:apps/c t:apps/workbench t:packages/backend t:packages/mid t:packages/workbench t:tools/gate tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:packages/workbench tc:tools/bench tc:tools/bench-js tc:tools/gate',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native ladder/js libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/js t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:packages/workbench t:tools/bench t:tools/bench-js t:tools/gate tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:packages/workbench tc:tools/bench tc:tools/bench-js tc:tools/gate',
  },
  '#25': {
    test: 'bench ladder/js spec/native t:apps/c t:apps/workbench t:packages/backend t:packages/mid t:packages/toolkit t:packages/workbench t:tools/gate tc:apps/c tc:apps/gb tc:apps/js tc:apps/query tc:apps/tensor tc:apps/typed tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:packages/toolkit tc:packages/workbench tc:tools/bench tc:tools/bench-js tc:tools/gate',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native ladder/js libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/gb t:apps/js t:apps/query t:apps/tensor t:apps/typed t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:packages/toolkit t:packages/workbench t:tools/bench t:tools/bench-js t:tools/gate tc:apps/c tc:apps/gb tc:apps/js tc:apps/query tc:apps/tensor tc:apps/typed tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:packages/toolkit tc:packages/workbench tc:tools/bench tc:tools/bench-js tc:tools/gate',
  },
  // apps/c alone: no spec suite (apps/wasm does not depend on it), the benchmarks (tools/bench does), and nothing of
  // apps/js (it took apps/c's WASI runners from CTK-JS-003 until CTK-JS-009 moved them to apps/wasm)
  '#26': {
    test: 'bench t:apps/c tc:apps/c tc:apps/workbench tc:tools/bench tc:tools/bench-js',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native t:apps/c t:apps/workbench t:tools/bench t:tools/bench-js tc:apps/c tc:apps/workbench tc:tools/bench tc:tools/bench-js',
  },
  // zstd's manifest changed: the gate's and gated's tests read the manifests (.gate.d/); apps/wasm's changes are tests,
  // which the spec runner does not read (declared inputs): no spec/native-checked
  '#27': {
    test: 'bench ladder/js spec/native t:apps/c t:apps/wasm t:packages/backend t:packages/mid tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native ladder/js libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/js t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:tools/bench t:tools/bench-js t:tools/gate tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js',
  },
  '#27 inline-a64': {
    test: 'bench ladder/js spec/native t:apps/c t:apps/wasm t:packages/mid tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js',
    checkpoint: 'bench bench-js corpus/c-testsuite/native corpus/torture/native ladder/js libc-test/native realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/js t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:tools/bench t:tools/bench-js t:tools/gate tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js',
  },
  // its checkpoint runs test/apps/c, which the remat bug broke (92b3a67): its targeted gate had not. Its apps/wasm
  // files are tests (apps/wasm/test), which the spec runner does not read (declared inputs): no spec/native-checked
  '#27 rv32-remat': {
    test: 'bench ladder/js spec/native t:apps/wasm t:packages/backend tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:tools/bench tc:tools/bench-js',
    checkpoint: 'bench bench-js ladder/js realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/js t:apps/wasm t:apps/workbench t:packages/backend t:tools/bench t:tools/bench-js tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:tools/bench tc:tools/bench-js',
  },
  '#27 vectorize': {
    test: 'bench ladder/js spec/native t:apps/wasm t:packages/backend t:packages/mid tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js',
    checkpoint: 'bench bench-js ladder/js realworld/doom/native realworld/lua/native realworld/sqlite/native realworld/zstd/native spec/native stress/js-gc t:apps/c t:apps/js t:apps/wasm t:apps/workbench t:packages/backend t:packages/mid t:tools/bench t:tools/bench-js tc:apps/c tc:apps/js tc:apps/wasm tc:apps/workbench tc:packages/backend tc:packages/mid tc:tools/bench tc:tools/bench-js',
  },
};
const short = (names: string[]) => names.map(s => s.replace(/^test\//, 't:').replace(/^typecheck\//, 'tc:')).join(' ');

test('the pull requests of 2026-12-07: every case is in the fixture', () => {
  assert.deepEqual(PRS.map(p => p.name), PR_CASES.map(p => p.name));
  assert.deepEqual(Object.keys(EXPECTED), PR_CASES.map(p => p.name));
});

for (const pr of PRS)
  test(`${pr.name} (${pr.what}): test and checkpoint as expected; pr requires what it reaches, recommends the rest, Csmith once`, () => {
    const change = changeFor(pr.files, pr.roots);
    assert.equal(short(suitesOf(planFor('test', change))), EXPECTED[pr.name]!.test, 'test');
    assert.equal(short(suitesOf(planFor('checkpoint', change))), EXPECTED[pr.name]!.checkpoint, 'checkpoint');
    const p = planFor('pr', change);
    const all = defaultFamilies(cat);
    const reached = all.filter(f => reaches(change, f));
    assert.deepEqual(p.picks.filter(x => x.strength === 'required').map(x => x.family), reached);
    assert.equal(p.picks.length, all.length);
    assert.equal(p.requests[0]!.budgetMs !== undefined, reached.length < all.length);
    // every one of them reaches apps/c: Csmith once, on the pull request's tree
    assert.deepEqual(p.requests.slice(1).map(r => [r.event, r.demands.length]), [['campaign', 1]]);
  });

test("phase 4c's agents: pr requires every suite the change reaches (the old driver's affected tier: 37 of 49); test and checkpoint take a fraction", () => {
  for (const name of ['#27 inline-a64', '#27 rv32-remat', '#27 vectorize']) {
    const { files, roots } = PRS.find(p => p.name === name)!;
    const change = changeFor(files, roots);
    // a type-check is one 12-second job per workspace the change reaches, at every event: counted, the bounds would
    // move with every workspace added downstream (tools/bench-js, CTK-JS-008), so they count the other suites
    const counted = (p: ReturnType<typeof plan>) => p.picks.filter(x => !x.family.name.startsWith('typecheck/'));
    const pr = counted(planFor('pr', change)).filter(x => x.strength === 'required').length;
    assert.ok(counted(planFor('test', change)).length <= pr / 4, `${name}: test`);
    assert.ok(counted(planFor('checkpoint', change)).length <= pr / 2, `${name}: checkpoint`);
  }
});

test('integrate: the demands whose inputs are equal on a part\'s tree say so', () => {
  const change = changeFor(['apps/c/src/x.ts', 'apps/query/src/y.ts']);
  // the part changed only apps/query: every family that does not read apps/query has its inputs
  const inputs = (f: { workspaces: string[] }) => (cat.closure(f).includes('apps/query') ? 'q2' : cat.closure(f).includes('apps/c') ? 'c2' : 'same');
  const part = { name: 'p', inputs: (f: { workspaces: string[] }) => (cat.closure(f).includes('apps/c') ? 'c1' : inputs(f)), campaigned: false };
  const p = planFor('integrate', change, { inputs, parts: [part] });
  const d = p.requests[0]!.demands;
  for (const [i, from] of p.fromParts) assert.ok(!d[i]!.family.startsWith('test/apps/c') && from[0] === 'p');
  assert.ok([...p.fromParts.keys()].some(i => d[i]!.family === 'test/apps/query'));
});

// ------------------------------------------------------------------ git: the fixture, the fingerprints, the command

const hasCommits = isGit(REPO) && PR_CASES.every(c => spawnSync('git', ['-C', REPO, 'cat-file', '-e', `${c.head}^{commit}`]).status === 0 && spawnSync('git', ['-C', REPO, 'cat-file', '-e', `${c.base}^{commit}`]).status === 0);

test('the fixture is what git says the pull requests changed', { skip: !hasCommits && 'not a git checkout with these commits (a gate copy, a shallow clone)' }, () => {
  assert.deepEqual(pullRequestChanges(REPO, PR_CASES), PRS);
});

test("fingerprints: equal for a family whose inputs a change did not touch, different where it did (#26: apps/c only)", { skip: !hasCommits && 'not a git checkout with these commits' }, () => {
  const c = PR_CASES.find(x => x.name === '#26')!;
  const before = fingerprinter(cat, treeOf(REPO, c.base));
  const after = fingerprinter(cat, treeOf(REPO, c.head));
  assert.equal(before(cat.family('test/apps/query')), after(cat.family('test/apps/query')));
  assert.equal(before(cat.family('spec/native')), after(cat.family('spec/native')));
  assert.notEqual(before(cat.family('test/apps/c')), after(cat.family('test/apps/c')));
  assert.notEqual(before(cat.family('bench')), after(cat.family('bench')));
});

test('npm run gate -- plan: the table for a change; an unknown event is a usage error', () => {
  const gate = new URL('../bin/gate.ts', import.meta.url).pathname;
  const r = spawnSync(process.execPath, [gate, 'plan', 'checkpoint', '--changed', 'apps/query/src/q1.ts'], { encoding: 'utf8', cwd: REPO });
  const out = r.stdout;
  // the files it loaded, first
  assert.match(r.stderr, /^config: \.gate\.d\/ 01-hosts\.ts, /);
  assert.match(out, /^plan checkpoint on tree /);
  assert.match(out, /changed: apps\/query\n/);
  // without the hosts' toolchains (--toolchains) a fingerprint misses a part: `?`
  assert.match(out, /required\s+test\/apps\/query\s+x64\s+1 item .* (?:[0-9a-f]{16}|no-git:\S+)\?\n/);
  assert.doesNotMatch(out, /csmith|spec\/native/);
  const json = JSON.parse(execFileSync(process.execPath, [gate, 'plan', 'pr', '--changed', 'apps/query/src/q1.ts', '--json'], { encoding: 'utf8', cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'] })) as RequestSpec[];
  assert.deepEqual(json.map(r => r.event), ['pr']);
  const bad = spawnSync(process.execPath, [gate, 'plan', 'everything'], { encoding: 'utf8', cwd: REPO });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /an event first/);
});

test("outside a git checkout (a gate's copy): the changed files must be given; no fingerprints", () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-plan-'));
  try {
    const config = { ...CONFIG, root: dir };
    const p = planTree({ event: 'test', config, changed: ['apps/query/src/q1.ts'] });
    assert.deepEqual([p.tree, suitesOf(p)], ['no-git', ['test/apps/query', 'typecheck/apps/query']]);
    assert.equal(p.requests[0]!.demands[0]!.inputs, 'no-git:test/apps/query?');
    assert.throws(() => planTree({ event: 'test', config }), /not a git checkout/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--also adds a suite to the event\'s plan, filtering nothing; --suites alone would plan nothing; pr refuses it (CTK-033 C4)', () => {
  const change = changeFor(['packages/mid/test/opt.test.ts']);
  const base = suitesOf(planFor('test', change));
  // an on-request suite (a slow engine's) that no test row takes: D's spec/interp-eh, A's eh-interp
  const extra = cat.families.find(f => f.onRequest && f.suite && f.suite.engine === 'interp' && !base.includes(f.suite.name))!.suite!.name;
  const p = planFor('test', change, { also: [extra] });
  assert.deepEqual(suitesOf(p), [...base, extra].sort());
  assert.equal(p.picks.find(x => x.family.suite?.name === extra)!.why, 'asked for with --also');
  assert.ok(p.requests[0]!.demands.filter(d => d.suite === extra).every(d => d.strength === 'required' && d.why === 'asked for with --also'));
  assert.match(render(p, POLICY).join('\n'), /why: asked for with --also\n +required +spec\//);
  // --suites names it, but test takes no row for it: nothing to run, and a note says why
  const only = planFor('test', change, { suites: [extra] });
  assert.deepEqual(suitesOf(only), []);
  assert.match(only.notes.join('\n'), /named in --suites, but test does not take it/);
  // with --suites as well, --also is not filtered out
  assert.deepEqual(suitesOf(planFor('test', change, { suites: ['test/packages/mid'], also: [extra] })), ['test/packages/mid', extra].sort());
  assert.throws(() => planFor('pr', change, { also: [extra] }), /--also: pr's plan is the tracked event table/);
  assert.throws(() => planFor('test', change, { also: ['spec/nowhere'] }), /--also spec\/nowhere: no such suite/);
});

test('--also cannot make test or checkpoint select every suite: the policy is checked on the final selection (PR #31 review)', () => {
  const all = defaultFamilies(cat).map(f => f.suite!.name);
  for (const event of ['test', 'checkpoint'] as const) {
    const change = changeFor(['packages/mid/test/opt.test.ts']);
    const taken = new Set(suitesOf(planFor(event, change)));
    const rest = all.filter(n => !taken.has(n));
    assert.ok(rest.length > 1, `${event}: the plan leaves suites out`);
    assert.throws(() => planFor(event, change, { also: rest }), new RegExp(`policy: ${event} with --also selects every suite, which only pr and above may`));
    // short of every suite, --also is taken as before
    assert.deepEqual(suitesOf(planFor(event, change, { also: rest.slice(1) })).length, all.length - 1);
  }
});

test('--suites names the tests of what the change edits that it leaves out (the own rows); a warning, the plan stays as asked (CTK-035 item 2)', () => {
  // G's case: a change to apps/wasm (and packages/mid), tested with --suites on its new spec suite only
  const c = changeFor(['apps/wasm/src/spec/main.ts', 'packages/mid/src/x.ts']);
  const narrowed = planFor('test', c, { suites: ['spec/native'] });
  assert.deepEqual(suitesOf(narrowed), ['spec/native']);
  assert.ok(narrowed.notes.includes('--suites leaves out test/apps/wasm, test/packages/mid: the tests of what you changed; add them, or use --also'), narrowed.notes.join('\n'));
  // the type-checks and bench it also leaves out (reached rows) are what --suites is for: not named
  assert.ok(!narrowed.notes.some(n => /typecheck\/|bench/.test(n)), narrowed.notes.join('\n'));
  // the plan's text and the submission carry the note (both print the plan's notes)
  assert.ok(render(narrowed, POLICY).includes('  --suites leaves out test/apps/wasm, test/packages/mid: the tests of what you changed; add them, or use --also'));
  // asked for, or added with --also, or no --suites at all: nothing to say
  const quiet = (o: Partial<Parameters<typeof plan>[0]>) => planFor('test', c, o).notes.filter(n => n.startsWith('--suites leaves out'));
  assert.deepEqual(quiet({ suites: ['spec/native', 'test/apps/wasm', 'test/packages/mid'] }), []);
  assert.deepEqual(quiet({ suites: ['spec/native'], also: ['test/apps/wasm', 'test/packages/mid'] }), []);
  assert.deepEqual(quiet({}), []);
  assert.deepEqual(quiet({ suites: ['spec/native', 'test/apps/wasm'] }), ['--suites leaves out test/packages/mid: the tests of what you changed; add them, or use --also']);
});

test('plan: each request says how long it would take on idle hosts, at the configured times (CTK-035 item 5)', async () => {
  const { idleForecast } = await import('../src/plan.ts');
  const pl = planFor('test', changeFor(['apps/wasm/src/spec/main.ts']));
  const f = idleForecast(CONFIG, pl.requests[0]!);
  assert.ok(!('blocked' in f), JSON.stringify(f));
  // every demand's configured time, packed on uu and bling: more than the longest demand, less than all of them in a row
  const ests = pl.requests[0]!.demands.map(d => d.fixedMs + d.perItemMs * d.items.length);
  assert.ok(f.remainingMs >= Math.max(...ests) && f.remainingMs < ests.reduce((a, b) => a + b, 0), `${f.remainingMs} of ${ests.join(', ')}`);
  assert.equal(f.configured.length, pl.requests[0]!.demands.length);
  const text = render({ ...pl, expected: [f] }, POLICY).find(l => l.startsWith('  request 1:'))!;
  assert.match(text, /, about \d+ core-minutes; expected (about \d+ min|under a minute) on idle hosts \(configured times\)$/);
});
