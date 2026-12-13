// Root files read precisely (roots.ts): package.json, package-lock.json, .gitignore; and how affected() uses them.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { treeInfo } from '../cache.ts';
import { ignoreChanges, lockReach, packageJsonReach, rootReach, workspaceListReach } from '../roots.ts';
import { affected, expandWorkspaces, readWorkspaces } from '../select.ts';

const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-roots-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const DIRS = ['apps/c', 'apps/typed', 'packages/toolkit', 'tools/gate'];
const expand = (entries: string[]) => entries.flatMap(e => (e === 'tools/*' ? ['tools/bench', 'tools/gate'] : [e]));
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

const pkg = { name: 'root', private: true, workspaces: ['packages/*', 'apps/*'], scripts: { test: 'x' }, devDependencies: { prettier: '3.0.0' } };

test('package.json: scripts and added workspaces reach only those; anything else everything', () => {
  // this branch: a workspace and a script added
  assert.deepEqual(packageJsonReach(json(pkg), json({ ...pkg, workspaces: [...pkg.workspaces, 'tools/gate'], scripts: { ...pkg.scripts, gate: 'node tools/gate/gate.ts' } }), expand), {
    dirs: ['tools/gate'],
  });
  assert.deepEqual(packageJsonReach(json(pkg), json({ ...pkg, scripts: { test: 'y' } }), expand), { dirs: [] });
  // a dependency of the root, a removed or renamed workspace, another field, a file that does not parse
  assert.match((packageJsonReach(json(pkg), json({ ...pkg, devDependencies: { prettier: '3.1.0' } }), expand) as { all: string }).all, /devDependencies changed/);
  assert.match((packageJsonReach(json(pkg), json({ ...pkg, workspaces: ['packages/*'] }), expand) as { all: string }).all, /workspaces removed or renamed \(apps\/\*\)/);
  assert.match((packageJsonReach(json(pkg), json({ ...pkg, type: 'module' }), expand) as { all: string }).all, /type changed/);
  assert.match((packageJsonReach(json(pkg), '{ not json', expand) as { all: string }).all, /does not parse/);
});

const lock = {
  name: 'root',
  lockfileVersion: 3,
  requires: true,
  packages: {
    '': { name: 'root', workspaces: ['packages/*', 'apps/*'], devDependencies: { prettier: '3.0.0' } },
    'apps/c': { name: '@x/c', version: '0.1.0', dependencies: { '@x/toolkit': '0.2.0' } },
    'apps/typed': { name: '@x/typed', version: '0.1.0', devDependencies: { typescript: '7.0.2' } },
    'packages/toolkit': { name: '@x/toolkit', version: '0.2.0' },
    'node_modules/@x/c': { resolved: 'apps/c', link: true },
    'node_modules/@x/typed': { resolved: 'apps/typed', link: true },
    'node_modules/@x/toolkit': { resolved: 'packages/toolkit', link: true },
    'node_modules/typescript': { version: '7.0.2', resolved: 'https://registry.npmjs.org/typescript/-/typescript-7.0.2.tgz', integrity: 'sha512-a' },
  },
};
const withPackages = (over: Record<string, unknown>, drop: string[] = []) => {
  const p: Record<string, unknown> = { ...lock.packages, ...over };
  for (const d of drop) delete p[d];
  return json({ ...lock, packages: p });
};

test('package-lock.json: workspace entries and their links reach those workspaces; a real package everything', () => {
  // this branch: the root entry's workspace list grows, the new workspace's entry and its link appear
  const branch = withPackages({
    '': { ...lock.packages[''], workspaces: ['packages/*', 'apps/*', 'tools/gate'] },
    'tools/gate': { name: '@x/gate', version: '0.1.0', devDependencies: { typescript: '7.0.2' } },
    'node_modules/@x/gate': { resolved: 'tools/gate', link: true },
  });
  assert.deepEqual(lockReach(json(lock), branch, DIRS), { dirs: ['tools/gate'] });
  // a workspace's own entry (a dependency added to it)
  assert.deepEqual(lockReach(json(lock), withPackages({ 'apps/c': { ...lock.packages['apps/c'], dependencies: { '@x/toolkit': '0.2.0', '@x/typed': '0.1.0' } } }), DIRS), { dirs: ['apps/c'] });
  // a version bump of a shared package, a new real package, a nested one inside a workspace
  const bump = lockReach(json(lock), withPackages({ 'node_modules/typescript': { ...lock.packages['node_modules/typescript'], version: '7.0.3', integrity: 'sha512-b' } }), DIRS);
  assert.match((bump as { all: string }).all, /node_modules\/typescript changed/);
  assert.ok('all' in lockReach(json(lock), withPackages({ 'node_modules/left-pad': { version: '1.0.0' } }), DIRS));
  assert.ok('all' in lockReach(json(lock), withPackages({ 'apps/c/node_modules/typescript': { version: '6.0.0' } }), DIRS));
  // the root's own dependencies, a removed workspace, another field, a file that does not parse
  assert.ok('all' in lockReach(json(lock), withPackages({ '': { ...lock.packages[''], devDependencies: { prettier: '3.1.0' } } }), DIRS));
  assert.ok('all' in lockReach(json(lock), withPackages({ '': { ...lock.packages[''], workspaces: ['packages/*'] } }), DIRS));
  assert.ok('all' in lockReach(json(lock), json({ ...lock, lockfileVersion: 2 }), DIRS));
  assert.ok('all' in lockReach(json(lock), '{', DIRS));
  // a link that points elsewhere is not a workspace's link
  assert.ok('all' in lockReach(json(lock), withPackages({ 'node_modules/@x/c': { resolved: 'vendor/c', link: true } }), DIRS));
});

const git = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.email=gate@test', '-c', 'user.name=gate', ...a], { encoding: 'utf8' });

test('.gitignore: a line that hides an untracked file a workspace reads selects that workspace, and only then', () => {
  const repo = join(tmp, 'ignore');
  mkdirSync(join(repo, 'apps/typed/test'), { recursive: true });
  mkdirSync(join(repo, 'apps/c'), { recursive: true });
  writeFileSync(join(repo, 'package.json'), json({ name: 'root', workspaces: ['apps/*'] }));
  writeFileSync(join(repo, 'apps/typed/package.json'), json({ name: '@x/typed' }));
  writeFileSync(join(repo, 'apps/c/package.json'), json({ name: '@x/c' }));
  writeFileSync(join(repo, 'apps/typed/test/t.test.ts'), "readFileSync('fixture.txt')\n");
  writeFileSync(join(repo, '.gitignore'), 'out/\n');
  git(repo, 'init', '-q');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD').trim();
  // untracked, not ignored: the copy holds it; generated output under out/, ignored before and after
  writeFileSync(join(repo, 'apps/typed/test/fixture.txt'), 'data\n');
  mkdirSync(join(repo, 'apps/c/out'), { recursive: true });
  writeFileSync(join(repo, 'apps/c/out/a.wasm'), '');
  // a line that changes nothing
  writeFileSync(join(repo, '.gitignore'), 'out/\n*.log\n');
  assert.deepEqual(ignoreChanges(repo, base), []);
  // a line that hides the fixture: the copy would lose it
  writeFileSync(join(repo, '.gitignore'), 'out/\n*.log\nfixture.txt\n');
  assert.deepEqual(ignoreChanges(repo, base), ['apps/typed/test/fixture.txt']);
  const tree = treeInfo(repo).hash;
  writeFileSync(join(repo, 'package.json'), json({ name: 'renamed', workspaces: ['apps/*'] }));
  const { reach, extra } = rootReach(repo, base, ['.gitignore', 'package.json'], ['apps/c', 'apps/typed'], e => expandWorkspaces(repo, e), { tree, worktree: true });
  assert.deepEqual(reach.get('package.json'), { dirs: [] });
  const a = affected(readWorkspaces(repo), ['.gitignore', ...extra], reach);
  assert.deepEqual([[...a.direct], a.all], [['apps/typed'], false]);
});

test('the workspace list npm reads: changed by a workspace added, removed, renamed or unparseable, or added to the root', () => {
  const pkg = (name: string, version = '1.0.0') => json({ name, version });
  assert.deepEqual(workspaceListReach([{ dir: 'apps/c', base: pkg('c'), head: pkg('c', '1.1.0') }], undefined), { dirs: [] });
  assert.deepEqual(workspaceListReach([], { dirs: [] }), { dirs: [] });
  assert.match((workspaceListReach([{ dir: 'apps/c', base: pkg('c'), head: pkg('c2') }], undefined) as { all: string }).all, /named c2, not c/);
  assert.match((workspaceListReach([{ dir: 'apps/n', base: null, head: pkg('n') }], undefined) as { all: string }).all, /added/);
  assert.match((workspaceListReach([{ dir: 'apps/c', base: pkg('c'), head: '{' }], undefined) as { all: string }).all, /does not parse/);
  assert.match((workspaceListReach([], { dirs: ['tools/gate'] }) as { all: string }).all, /workspaces added \(tools\/gate\)/);
});

test('a workspace added to the root with a lock file that registers it alone leaves the workspace list unchanged for the other suites', () => {
  const pkg = (name: string) => json({ name, version: '1.0.0' });
  const added = [{ dir: 'tools/new', base: null, head: pkg('new') }];
  // the root adds tools/new, the lock file has its entry and link: the other suites' npm is unchanged
  assert.deepEqual(workspaceListReach(added, { dirs: ['tools/new'] }, { dirs: ['tools/new'] }), { dirs: [] });
  // no lock file change, or one that reaches everything (its name replaced a real package's entry): everything
  assert.match((workspaceListReach(added, { dirs: ['tools/new'] }) as { all: string }).all, /does not register/);
  assert.match((workspaceListReach(added, { dirs: ['tools/new'] }, { all: 'package-lock.json: node_modules/esbuild changed' }) as { all: string }).all, /does not register/);
  assert.match((workspaceListReach(added, { dirs: ['tools/new', 'tools/other'] }, { dirs: ['tools/new'] }) as { all: string }).all, /does not register/);
  // a workspace package.json added that the root did not add (a glob entry): as before
  assert.match((workspaceListReach([{ dir: 'apps/n', base: null, head: pkg('n') }], { dirs: ['tools/new'] }, { dirs: ['tools/new'] }) as { all: string }).all, /apps\/n\/package.json added/);
  // the lock file's rule 2: a link that replaces a real package's entry reaches everything
  const lock = (pkgs: Record<string, unknown>, ws: string[]) => json({ name: 'r', lockfileVersion: 3, requires: true, packages: { '': { name: 'r', workspaces: ws }, ...pkgs } });
  const real = { 'node_modules/esbuild': { version: '0.25.0', resolved: 'https://registry.npmjs.org/esbuild/-/esbuild-0.25.0.tgz' } };
  const shadow = { 'node_modules/esbuild': { resolved: 'tools/new', link: true }, 'tools/new': { name: 'esbuild', version: '1.0.0' } };
  const fresh = { ...real, 'node_modules/@x/new': { resolved: 'tools/new', link: true }, 'tools/new': { name: '@x/new', version: '1.0.0' } };
  assert.match((lockReach(lock(real, ['apps/*']), lock(shadow, ['apps/*', 'tools/new']), ['tools/new']) as { all: string }).all, /node_modules\/esbuild changed/);
  assert.deepEqual(lockReach(lock(real, ['apps/*']), lock(fresh, ['apps/*', 'tools/new']), ['tools/new']), { dirs: ['tools/new'] });
});
