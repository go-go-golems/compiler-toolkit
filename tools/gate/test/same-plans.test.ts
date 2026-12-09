// same-plans.test.ts — moving this repository's setup from the gate's own modules (suites.ts, hosts.ts, events.ts, the
// exclusions in inputs.ts, ON_REQUEST in select.ts, the Csmith special case in plan.ts) into .gate.d/ changed nothing
// about what runs (CTK-029 design-doc/02 §7). fixtures/plans-phase7.json is the planner's decisions before the move
// (90bc440, the ticket's scripts/06): every family with its resolved inputs, and for the nine pull-request cases of
// 2026-12-07 and phase 6's ten single changed files, every event's requests. This test makes the same snapshot from
// .gate.d/ and compares, with the differences the move meant, each said:
//
//   1. tools/gated merged into tools/gate (decision 1): its two families are gone, and the npm workspace list (what a
//      suite run through npm reads of the other workspaces) no longer names it;
//   2. tools/gate's own families read what the gate is now (its configuration, .gate.d/, besides the manifests its
//      tests read) and take the merged package's minutes; check/ticket-references runs `refs.ts --inert ttmp/` over
//      the workspaces without tools/gated. For these three, the plans must still pick them in the same places, with the
//      same strength, on the same architectures: only their definition, inputs and estimate differ;
//   3. a suite's fetch is no host need (CTK-033 B1): its job runs it on whichever host runs it, so `data:spec`, the
//      spec suites' fetch, left their needs. Every other need is the same.
//   4. CTK-032 (Wasm exception handling) redefined suites on purpose: spec/interp, spec/native and spec/native-checked
//      also run the eh scripts (another fetch, another definition), and the clang references of Lua, xz and
//      MicroPython pass, so their native suites expect more runs (more items). These must still be picked in the same
//      places, with the same strength, on the same architectures.
//   5. CTK-038 added a workspace, apps/js: its two families are new, the npm workspace list names it, and the plans
//      take its suites where a change reaches it (its type-check at `test`, its tests from `checkpoint` on). Taken out,
//      every family and plan is as before. CTK-JS-001 added apps/js's package ladder, ladder/js (from `checkpoint` on,
//      where a change edits apps/js), the same way; CTK-JS-005 its collector's stress column, stress/js-gc (from
//      `checkpoint` on, where a change reaches apps/js).
//   6. elastic jobs (CTK-041): the npm test suites set CTK_TEST_JOBS and declare a range of workers, the corpus and
//      libc-test suites a range and batches, and the torture corpus's least is 2 cores (it was 4). Their definitions
//      differ, the torture families' cores, and the demands carry `upTo` and `batch`; where and how strongly the plans
//      pick them is the same.
//   7. the timed family's timeout is 60 minutes (CTK-042): a full run takes about 36, and 20 killed each one once.
//   8. CTK-JS-009 moved apps/c's native/ (the native WASI host, in C) to apps/wasm's src/native/: apps/c's suites read
//      it as part of apps/wasm, a dependency they already read whole, so `apps/c/native/**` left their inputs. Taken
//      out, their inputs are as before.
//   9. CTK-JS-008 added a workspace, tools/bench-js (the JS benchmarks against node, on tools/bench's runner pieces):
//      its test and type-check families and its check, bench-js, are new, the npm workspace list names it, and the plans
//      take them where a change reaches it (difference 5's way). The one timing family, bench/timed, runs its runner
//      too, so it reads tools/bench-js and what that reads (apps/js); taken out, its inputs are as before.
//  10. CTK-JS-010 runs each workspace's tests per file and checks mode (tools/gate/node-tests.ts, a lister, batches of
//      one): the test families' definitions differ, they read the runner and its reporter and no longer run through npm
//      (no npm workspace list), and their demands are listed on a host (`itemize`). The type-check is no longer dropped
//      where the workspace's tests run, and is in every tier: taken out where the same request tests its workspace (the
//      rule before), the plans are as before.
//  11. CTK-JS-010 also took what only schedules a suite (its jobs and timeout) out of the definition its fingerprint
//      hashes: every family's definition hash differs. Taken out, the families are as before.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { changeOf, plan } from '../src/plan.ts';
import { ONE_FILE, snapshot } from './plan-snapshot.ts';
import type { FamilyLike, PlanLike } from './plan-snapshot.ts';
import { catalogue } from './repo.ts';

interface Snap {
  families: Record<string, unknown>[];
  demands: string[];
  plans: { case: string; event: string; onRequest?: string[]; error?: string; requests?: { demands: number[] }[] }[];
}

const BEFORE = JSON.parse(readFileSync(new URL('./fixtures/plans-phase7.json', import.meta.url), 'utf8')) as Snap & { before: string };
const PRS = JSON.parse(readFileSync(new URL('./fixtures/prs-2026-12-07.json', import.meta.url), 'utf8')) as { name: string; files: string[]; roots: Record<string, unknown> }[];

const GONE = ['test/tools/gated', 'typecheck/tools/gated'];
const CHANGED = ['test/tools/gate', 'typecheck/tools/gate', 'check/ticket-references'];
const GATED_NPM = 'tools/gated=@go-go-golems/ctk-gated';
/** differences 5 and 9: the workspaces CTK-038 and CTK-JS-008 added (with CTK-JS-005's stress/js-gc), their families (in the catalogue's order) and
 * their entries in the npm workspace list */
const ADDED = ['test/apps/js', 'test/tools/bench-js', 'typecheck/apps/js', 'typecheck/tools/bench-js', 'ladder/js', 'bench-js', 'stress/js-gc'];
const ADDED_NPM = ['apps/js=@go-go-golems/ctk-js', 'tools/bench-js=@go-go-golems/ctk-bench-js'];
/** difference 9: what the timing family reads of tools/bench-js and apps/js */
function timedJs(f: Record<string, unknown>): Record<string, unknown> {
  if (f['key'] !== 'bench/timed') return f;
  const js = (x: string) => ['apps/js', 'tools/bench-js'].some(w => x === w || x.replace(/^!/, '').startsWith(`${w}/`));
  const i = f['inputs'] as { globs: string[]; own: string[]; workspaces: string[] };
  const out = (xs: string[]) => xs.filter(x => !js(x));
  return { ...f, workspaces: out(f['workspaces'] as string[]), inputs: { ...i, globs: out(i.globs), own: out(i.own), workspaces: out(i.workspaces) } };
}
/** difference 4: redefined by CTK-032 */
const REDEFINED = ['spec/interp', 'spec/native', 'spec/native-checked', ...['lua', 'xz', 'micropython'].flatMap(p => [`realworld/${p}/native`, `realworld-rt/${p}/native`])];
/** the fetches of the snapshot's time, which were needs then (difference 3) */
const FETCHED = ['data:spec'];
const needs = (n: unknown) => (n as string[]).filter(x => !FETCHED.includes(x));
/** the families CTK-041 made elastic (difference 6) */
const ELASTIC = (key: string) => key.startsWith('test/') || key.startsWith('corpus/') || key.startsWith('libc-test');
const TORTURE = (key: string) => key.startsWith('corpus/torture');
/** difference 8: the glob CTK-JS-009 took out of apps/c's suites' inputs */
const MOVED_GLOB = 'apps/c/native/**';
function elastic(key: string, f: Record<string, unknown>): Record<string, unknown> {
  if (!ELASTIC(key)) return f;
  const { upTo: _u, batch: _b, ...rest } = f as Record<string, unknown>;
  const i = rest['inputs'];
  return { ...rest, ...(i && typeof i === 'object' ? { inputs: { ...(i as object), definition: '(CTK-041)' } } : {}), ...(TORTURE(key) ? { cores: '(CTK-041)' } : {}) };
}

/** difference 10: a test family as it was before CTK-JS-010 (the runner's inputs, the npm list and the listing out) */
const RUNNER = ['tools/gate/node-tests.ts', 'tools/gate/reporter.ts'];
function perFile(key: string, f: Record<string, unknown>): Record<string, unknown> {
  if (key.startsWith('typecheck/')) return { ...f, tiers: '(CTK-JS-010)' };
  if (!key.startsWith('test/')) return f;
  const { itemize: _i, preemptibleListed: _p, preemptible: _q, ...rest } = f;
  const i = rest['inputs'] as { globs?: string[]; npm?: unknown } | undefined;
  return { ...rest, ...(i && typeof i === 'object' ? { inputs: { ...i, ...(i.globs ? { globs: i.globs.filter(g => !RUNNER.includes(g)) } : {}), npm: '(CTK-JS-010)' } } : {}), ...('itemized' in rest ? { itemized: '(CTK-JS-010)' } : {}) };
}
/** difference 11: the definition hash, without the scheduling fields since CTK-JS-010 */
function definition(f: Record<string, unknown>): Record<string, unknown> {
  const i = f['inputs'] as Record<string, unknown> | undefined;
  return i && typeof i === 'object' && 'definition' in i ? { ...f, inputs: { ...i, definition: '(CTK-JS-010: hashed without jobs and timeout)' } } : f;
}
/** difference 10: a type-check the same request tests the workspace of (the planner dropped it before) */
const testedAlready = (ds: Record<string, unknown>[]) => (d: Record<string, unknown>) => {
  const f = d['family'] as string;
  return !(f.startsWith('typecheck/') && ds.some(x => x['family'] === `test/${f.slice('typecheck/'.length)}`));
};

function after(): Snap {
  const cat = catalogue();
  const cases = [...PRS.map(p => ({ name: p.name, files: p.files, roots: p.roots })), ...ONE_FILE.map(f => ({ name: f, files: [f], roots: {} }))];
  return snapshot(cat.families as unknown as FamilyLike[], cases, (event, c) =>
    plan({ event, change: changeOf(cat, c.files, new Map(Object.entries(c.roots)) as never), inputs: (f, arch) => `${f.name}|${f.variant}|${arch}`, tree: 'T', requester: 'agent', task: 'case', cat }) as unknown as PlanLike,
  ) as Snap;
}

/** a snapshot with the move's differences taken out (see the header) */
function normal(s: Snap): { families: Record<string, unknown>[]; plans: unknown[] } {
  const families = s.families
    .filter(f => !GONE.includes(f['key'] as string) && !ADDED.includes(f['key'] as string))
    .map(f => {
      if (CHANGED.includes(f['key'] as string) || REDEFINED.includes(f['key'] as string)) return perFile(f['key'] as string, { key: f['key'], suite: f['suite'], archs: f['archs'], tiers: f['tiers'], onRequest: f['onRequest'] });
      const i = f['inputs'] as { globs?: string[]; npm: string[] | null };
      const globs = i.globs ? { globs: i.globs.filter(g => g !== MOVED_GLOB) } : {};
      const g = perFile(f['key'] as string, elastic(f['key'] as string, { ...f, needs: needs(f['needs']), inputs: { ...i, ...globs, npm: i.npm?.filter(w => w !== GATED_NPM && !ADDED_NPM.includes(w)) ?? null } }));
      return definition(f['key'] === 'bench/timed' ? { ...timedJs(g), timeoutMin: '(CTK-042)' } : g);
    });
  const demand = (j: number) => {
    const d = JSON.parse(s.demands[j]!) as Record<string, unknown>;
    if (REDEFINED.includes(d['family'] as string)) return { family: d['family'], variant: d['variant'], arch: d['arch'], strength: d['strength'], suite: d['suite'] };
    if (CHANGED.includes(d['family'] as string)) return { family: d['family'], variant: d['variant'], arch: d['arch'], strength: d['strength'], items: d['items'], suite: d['suite'] };
    const e = perFile(d['family'] as string, elastic(d['family'] as string, { ...d, needs: needs(d['needs']) }));
    return d['family'] === 'bench/timed' ? { ...e, timeoutMs: '(CTK-042)' } : e;
  };
  const plans = s.plans.map(p => ({
    ...p,
    ...(p.onRequest ? { onRequest: p.onRequest.filter(n => !GONE.includes(n) && !ADDED.includes(n)) } : {}),
    ...(p.requests
      ? {
          requests: p.requests.map(r => {
            const ds = r.demands.map(demand).filter(d => !GONE.includes(d['family'] as string) && !ADDED.includes(d['family'] as string));
            return { ...r, demands: ds.filter(testedAlready(ds)) };
          }),
        }
      : {}),
  }));
  return { families, plans };
}

test('the plans before and after the move are the same: every family, and every event of the 19 cases', () => {
  const a = normal(after());
  const b = normal(BEFORE);
  assert.equal(BEFORE.plans.length, 19 * 7);
  assert.deepEqual(a.families.map(f => f['key']), b.families.map(f => f['key']), 'the same families, in the same order');
  for (let i = 0; i < b.families.length; i++) assert.deepEqual(a.families[i], b.families[i], String(b.families[i]!['key']));
  for (let i = 0; i < b.plans.length; i++) {
    const p = b.plans[i] as { case: string; event: string };
    assert.deepEqual(a.plans[i], b.plans[i], `${p.case} ${p.event}`);
  }
});

test('the differences the move meant are the only ones', () => {
  const a = after();
  const keys = (s: Snap) => s.families.map(f => f['key'] as string);
  assert.deepEqual(keys(BEFORE).filter(k => !keys(a).includes(k)), GONE);
  assert.deepEqual(keys(a).filter(k => !keys(BEFORE).includes(k)), ADDED);
  const def = (s: Snap, k: string) => (s.families.find(f => f['key'] === k)!['inputs'] as { definition: string }).definition;
  // ticket-references' command names the inert directory now (refs.ts --inert ttmp/)
  assert.notEqual(def(a, 'check/ticket-references'), def(BEFORE, 'check/ticket-references'));
  const globs = (s: Snap, k: string) => (s.families.find(f => f['key'] === k)!['inputs'] as { globs: string[] }).globs;
  assert.ok(globs(a, 'test/tools/gate').includes('.gate.d/**'), 'the gate tests read the configuration');
  // difference 8: apps/c's suites no longer name apps/c/native/ (its C host is apps/wasm's, which they read whole)
  const c = 'corpus/c-testsuite#engine=interp';
  assert.ok(globs(BEFORE, c).includes(MOVED_GLOB) && !globs(a, c).includes(MOVED_GLOB) && globs(a, c).includes('apps/wasm/**'));
});
