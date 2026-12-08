// Affected selection on synthetic workspace graphs and the suites' declared inputs.

import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from '../inputs.ts';
import { affected, matches, reachOf } from '../select.ts';
import type { Affected, Workspace } from '../select.ts';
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
const reach = (a: Affected, s: Suite) => reachOf(a, resolve(s, a.ws));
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

test('a suite pattern: a name, a prefix up to a slash, or a glob', () => {
  assert.ok(matches('spec/native-checked', 'spec') && matches('corpus/torture/interp', 'corpus/*/interp') && !matches('spec2', 'spec'));
  assert.ok(matches('spec/native', 'spec/native') && !matches('spec/native-checked', 'spec/native'));
});
