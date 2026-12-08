// Affected selection on synthetic workspace graphs and the suites' declared inputs, the tiers, and the hosts of a run.

import assert from 'node:assert/strict';
import test from 'node:test';
import { hostMap } from '../gate.ts';
import { HOSTS } from '../hosts.ts';
import { affected, matches, reach, select } from '../select.ts';
import type { Workspace } from '../select.ts';
import { SUITES } from '../suites.ts';
import type { InputDecl, Suite } from '../types.ts';

// toolkit <- mid <- wasm <- c <- bench; toolkit <- typed
const WS: Workspace[] = [
  { dir: 'packages/toolkit', name: 'tk', deps: [] },
  { dir: 'packages/mid', name: 'mid', deps: ['tk'] },
  { dir: 'apps/wasm', name: 'wasm', deps: ['tk', 'mid'] },
  { dir: 'apps/c', name: 'c', deps: ['tk', 'wasm'] },
  { dir: 'apps/typed', name: 'typed', deps: ['tk'] },
  { dir: 'tools/bench', name: 'bench', deps: ['c', 'wasm'] },
  { dir: 'tools/gate', name: 'gate', deps: [] },
];
const sorted = (s: Set<string>) => [...s].sort();
const suite = (name: string, workspaces: string[], inputs?: InputDecl): Suite => ({
  name,
  what: name,
  cwd: workspaces[0] ?? '.',
  argv: ['true'],
  report: 'exit',
  arch: ['x64'],
  jobs: 1,
  minutes: 1,
  timeout: 1,
  workspaces,
  ...(inputs ? { inputs } : {}),
  expect: {},
  tiers: ['affected'],
});
const S = [
  suite('test/packages/mid', ['packages/mid']),
  suite('test/apps/c', ['apps/c']),
  suite('realworld/zlib', ['apps/c'], { own: ['src/**', 'realworld/*.ts', 'realworld/zlib/**'] }),
  suite('test/apps/typed', ['apps/typed']),
  suite('bench', ['tools/bench']),
  suite('test/tools/gate', ['tools/gate']),
  suite('timed', ['tools/bench'], { paths: ['tools/uu/timed.sh'] }),
];
const reached = (files: string[], roots?: Parameters<typeof affected>[2]) => {
  const a = affected(WS, files, roots);
  return S.filter(s => reach(a, s).reached).map(s => s.name);
};

test('affected: a changed file reaches the suites whose declared inputs hold it', () => {
  // a dependency's sources reach its dependents, transitively; its tests only its own suites
  assert.deepEqual(reached(['packages/mid/src/x.ts']), ['test/packages/mid', 'test/apps/c', 'realworld/zlib', 'bench', 'timed']);
  assert.deepEqual(reached(['packages/mid/test/x.test.ts']), ['test/packages/mid']);
  assert.deepEqual(reached(['apps/typed/test/t.test.ts']), ['test/apps/typed']);
  assert.equal(reached(['packages/toolkit/src/a.ts']).length, 6);
  // a suite that reads part of its workspace: another project's directory, or the workspace's tests, do not reach it
  assert.deepEqual(reached(['apps/c/realworld/lua/x.c']), ['test/apps/c', 'bench', 'timed']);
  assert.deepEqual(reached(['apps/c/realworld/zlib/x.c']), ['test/apps/c', 'realworld/zlib', 'bench', 'timed']);
  assert.deepEqual(reached(['apps/c/test/a.test.ts']), ['test/apps/c']);
  // own: the change is in the suite's own workspace (the quick tier tests only those)
  const a = affected(WS, ['packages/mid/src/x.ts']);
  assert.deepEqual([reach(a, S[0]!), reach(a, S[1]!)], [{ reached: true, own: true }, { reached: true, own: false }]);
  assert.deepEqual(sorted(a.direct), ['packages/mid']);
  // a workspace whose name is a prefix of another's directory is not confused with it
  const ws = [...WS, { dir: 'apps/c2', name: 'c2', deps: [] }];
  assert.equal(reach(affected(ws, ['apps/c2/x.ts']), S[1]!).reached, false);
});

test('affected: ttmp/ reaches nothing; root files what roots.ts finds; other files outside the workspaces what declares them', () => {
  assert.deepEqual(reached(['ttmp/2001/01/02/XYZ-17--gate/log/01.md', 'ttmp/2001/01/01/XYZ-3--q1/scripts/03.mjs', 'README.md', 'tools/uu/README.md', '.github/workflows/test.yml']), []);
  // a workspace's Markdown: its own tests (they may check it), not its dependents
  const doc = affected(WS, ['apps/c/README.md']);
  assert.deepEqual([sorted(doc.docs), S.filter(s => reach(doc, s).reached).map(s => s.name)], [['apps/c'], ['test/apps/c']]);
  // a file outside the workspaces that a suite declares
  assert.deepEqual(reached(['tools/uu/timed.sh']), ['timed']);
  // root files without roots.ts (no git): package.json and the lockfile are read by every suite; a .gitignore reaches
  // everything (which untracked files a copy holds is not known)
  assert.equal(reached(['package-lock.json']).length, S.length);
  assert.equal(reached(['.gitignore']).length, S.length);
  // read precisely: a workspace's entry is a change to its package.json (read by it and by its dependents)
  const roots = new Map([
    ['package.json', { dirs: ['tools/gate'] }],
    ['package-lock.json', { dirs: ['packages/mid'] }],
    ['.gitignore', { dirs: [] }],
  ]);
  assert.deepEqual(reached(['package.json', 'package-lock.json', '.gitignore'], roots), ['test/packages/mid', 'test/apps/c', 'realworld/zlib', 'bench', 'test/tools/gate', 'timed']);
  assert.deepEqual(reached(['.gitignore'], roots), []);
  // npm reads every workspace's package.json for the workspace list: a suite run through npm is reached by another
  // workspace's package.json only when the list changed (roots.ts rule 4), or when that is not known (no git)
  const npm = suite('npm/apps/typed', ['apps/typed'], { npm: true });
  assert.deepEqual([false, true, true].map((_, i) => reach(affected(WS, ['apps/c/package.json'], [new Map([['npm:workspaces', { dirs: [] }]]), new Map([['npm:workspaces', { all: 'renamed' }]]), new Map()][i]), npm).reached), [false, true, true]);
  const all = affected(WS, ['package-lock.json'], new Map([['package-lock.json', { all: 'node_modules/x changed' }]]));
  assert.deepEqual([all.all, all.outside], [true, ['package-lock.json (node_modules/x changed)']]);
  assert.ok(S.every(s => reach(all, s).reached));
});

const hostOf = { x64: HOSTS['uu']!, arm64: HOSTS['bling']! };
const names = (sel: ReturnType<typeof select>, host: string) => sel.runs.find(r => r.host.name === host)?.suites.map(s => s.name) ?? [];

test('tiers: full is every native suite, on the host of each architecture; the interpreter and the emulator on request', () => {
  const sel = select(SUITES, { tier: 'full', affected: null, hostOf });
  const uu = names(sel, 'uu');
  const bling = names(sel, 'bling');
  assert.ok(uu.includes('test/apps/c') && uu.includes('spec/native') && uu.includes('corpus/torture/native') && uu.includes('bench'));
  assert.ok(uu.includes('realworld/sqlite/native') && uu.includes('realworld-rt/lua/native'));
  assert.ok(!uu.some(n => n.startsWith('typecheck/')));
  assert.deepEqual(bling.sort(), ['bench', 'spec/native', 'spec/native-checked', 'spec/rt-native', 'test/apps/wasm']);
  assert.deepEqual(sel.notRun, []);
  // native only by default (the user, 2026-12-07): every suite on the interpreter or the RV32 emulator is left out, and said so
  const slow = (n: string) => ['interp', 'rv32emu'].includes(SUITES.find(s => s.name === n)?.engine ?? '');
  const projects = new Set(SUITES.filter(s => s.name.startsWith('realworld/')).map(s => s.name.split('/')[1])).size;
  assert.ok(projects >= 7, `${projects} real-world projects`);
  assert.equal(SUITES.filter(s => slow(s.name)).length, 5 + 4 + 2 * projects * 2); // spec, the corpora, both ladders
  assert.deepEqual(uu.filter(slow), []);
  assert.ok(sel.onRequest.includes('corpus/torture/interp') && sel.onRequest.includes('spec/rv32-emu') && sel.onRequest.includes('realworld/lua/rv32emu'));
  assert.deepEqual(sel.onRequest.filter(n => !slow(n)), []);
  // asked for by --engines, one engine at a time, or by a suite's exact name (a prefix does not ask for them)
  const interp = names(select(SUITES, { tier: 'full', affected: null, hostOf, engines: ['interp'] }), 'uu');
  assert.ok(interp.includes('corpus/torture/interp') && interp.includes('spec/rv32') && interp.includes('realworld/lua/interp') && !interp.includes('spec/rv32-emu'));
  const both = select(SUITES, { tier: 'full', affected: null, hostOf, engines: ['interp', 'rv32emu'] });
  assert.deepEqual(both.onRequest, []);
  assert.deepEqual(names(select(SUITES, { tier: 'full', affected: null, hostOf, only: ['corpus/torture/interp'] }), 'uu'), ['corpus/torture/interp']);
  assert.deepEqual(names(select(SUITES, { tier: 'full', affected: null, hostOf, only: ['corpus/torture'] }), 'uu'), ['corpus/torture/native']);
  assert.deepEqual(names(select(SUITES, { tier: 'full', affected: null, hostOf, only: ['realworld/lua'] }), 'uu'), ['realworld/lua/native']);
  assert.equal(names(select(SUITES, { tier: 'full', affected: null, hostOf, only: ['realworld'] }), 'uu').length, projects);
  assert.throws(() => select(SUITES, { tier: 'full', affected: null, hostOf, engines: ['v8'] }), /no suite runs on it/);
  // without an arm64 host, the arm64 runs are reported as not run
  const x64only = select(SUITES, { tier: 'full', affected: null, hostOf: { x64: HOSTS['uu']! } });
  assert.deepEqual(x64only.notRun.map(n => n.suite).sort(), ['bench', 'spec/native', 'spec/native-checked', 'spec/rt-native', 'test/apps/wasm']);
});

test('tiers: affected follows the declared inputs; quick tests what changed and type-checks what it reaches', () => {
  const a = affected(WS, ['apps/wasm/src/x.ts']);
  const sel = select(SUITES, { tier: 'affected', affected: a, hostOf });
  const uu = names(sel, 'uu');
  assert.ok(uu.includes('spec/native') && uu.includes('test/apps/c') && uu.includes('corpus/c-testsuite/native') && uu.includes('bench'));
  assert.ok(uu.includes('realworld/cjson/native') && !uu.includes('spec/interp') && !uu.includes('corpus/c-testsuite/interp'));
  assert.ok(!uu.includes('test/packages/toolkit') && !uu.includes('test/apps/typed'));
  assert.ok(names(sel, 'bling').includes('spec/native'));
  const q = select(SUITES, { tier: 'quick', affected: a, hostOf: { x64: HOSTS['laptop']! } });
  assert.deepEqual(names(q, 'laptop').sort(), ['check/ticket-references', 'test/apps/wasm', 'typecheck/apps/c', 'typecheck/tools/bench']);
  // nothing for a diary; a workspace's README: its tests only, in both tiers
  assert.deepEqual(select(SUITES, { tier: 'affected', affected: affected(WS, ['ttmp/a.md']), hostOf }).runs, []);
  const readme = affected(WS, ['apps/wasm/README.md']);
  assert.deepEqual(names(select(SUITES, { tier: 'affected', affected: readme, hostOf }), 'uu'), ['test/apps/wasm']);
  assert.deepEqual(names(select(SUITES, { tier: 'quick', affected: readme, hostOf: { x64: HOSTS['laptop']! } }), 'laptop'), ['test/apps/wasm']);
  // a suite filter by prefix or glob
  assert.ok(matches('spec/native-checked', 'spec') && matches('corpus/torture/interp', 'corpus/*/interp') && !matches('spec2', 'spec'));
  // PR #15 review: --suites applies before the type-checks a workspace's tests make redundant, so naming a changed
  // workspace's type-check runs it instead of selecting nothing
  const typed = affected(WS, ['apps/typed/src/index.ts']);
  const laptop = { x64: HOSTS['laptop']! };
  assert.deepEqual(names(select(SUITES, { tier: 'quick', affected: typed, hostOf: laptop, only: ['typecheck/apps/typed'] }), 'laptop'), ['typecheck/apps/typed']);
  assert.deepEqual(names(select(SUITES, { tier: 'quick', affected: typed, hostOf: laptop }), 'laptop'), ['test/apps/typed', 'check/ticket-references']);
  // a pattern that names no suite is refused, not an empty run that passes
  assert.throws(() => select(SUITES, { tier: 'quick', affected: typed, hostOf: laptop, only: ['typecheck/apps/typd'] }), /no such suite/);
});

test('hosts: the tier decides, --hosts overrides, two hosts of one architecture are refused', () => {
  assert.deepEqual(Object.values(hostMap('quick', HOSTS)).map(h => h.name), ['laptop']);
  assert.deepEqual(Object.values(hostMap('full', HOSTS)).map(h => h.name).sort(), ['bling', 'uu']);
  assert.deepEqual(Object.values(hostMap('full', HOSTS, ['laptop'])).map(h => h.name), ['laptop']);
  assert.throws(() => hostMap('full', HOSTS, ['laptop', 'uu']), /two x64 hosts/);
  assert.throws(() => hostMap('full', HOSTS, ['mars']), /unknown host mars/);
});

test('the suites: unique names, every expectation positive, every workspace real, data relative', () => {
  const seen = new Set<string>();
  for (const s of SUITES as Suite[]) {
    assert.ok(!seen.has(s.name), `duplicate ${s.name}`);
    seen.add(s.name);
    assert.ok(s.jobs >= 1 && s.minutes > 0 && s.timeout > 0, s.name);
    for (const d of s.data ?? []) assert.ok(!d.startsWith('/'), `${s.name}: ${d}`);
    for (const w of s.workspaces) assert.ok(WS.some(x => x.dir === w) || ['packages/rv32', 'packages/backend', 'apps/query', 'apps/tensor', 'apps/gb', 'packages/workbench', 'apps/workbench', 'tools/gated'].includes(w), `${s.name}: ${w}`);
  }
});
