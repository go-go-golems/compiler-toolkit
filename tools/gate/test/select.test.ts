// Affected selection on synthetic workspace graphs, the tiers, and the hosts of a run.

import assert from 'node:assert/strict';
import test from 'node:test';
import { hostMap } from '../gate.ts';
import { HOSTS } from '../hosts.ts';
import { isGit } from '../cache.ts';
import { affected, matches, select, ticketOf, ticketReaders } from '../select.ts';
import type { Workspace } from '../select.ts';
import { SUITES } from '../suites.ts';
import type { Suite } from '../types.ts';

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

test('affected: a workspace and everything that depends on it, transitively', () => {
  const a = affected(WS, ['packages/mid/src/x.ts']);
  assert.equal(a.all, false);
  assert.deepEqual(sorted(a.direct), ['packages/mid']);
  assert.deepEqual(sorted(a.dirs), ['apps/c', 'apps/wasm', 'packages/mid', 'tools/bench']);
  assert.deepEqual(sorted(affected(WS, ['apps/typed/test/t.test.ts']).dirs), ['apps/typed']);
  assert.deepEqual(sorted(affected(WS, ['packages/toolkit/src/a.ts']).dirs).length, 6);
  // a workspace whose name is a prefix of another's directory is not confused with it
  assert.deepEqual(sorted(affected([...WS, { dir: 'apps/c2', name: 'c2', deps: [] }], ['apps/c2/x.ts']).dirs), ['apps/c2']);
});

test('affected: documents reach their own tests, ticket files the code that names them; anything else outside the workspaces affects everything', () => {
  const none = affected(WS, ['ttmp/2001/01/02/XYZ-17--gate/log/01.md', 'README.md', 'ttmp/x/scripts/a.ts', 'tools/uu/README.md']);
  assert.equal(none.all, false);
  assert.equal(none.dirs.size + none.docs.size, 0);
  // a workspace's Markdown: its own tests, not its dependents
  const doc = affected(WS, ['apps/c/README.md']);
  assert.deepEqual([sorted(doc.docs), doc.dirs.size, doc.all], [['apps/c'], 0, false]);
  // a ticket folder named by a workspace's code reaches it like a change of the workspace; one named outside them, everything
  const ctk3 = 'ttmp/2001/01/01/XYZ-3--q1/scripts/03-readme-blocks.mjs';
  assert.equal(ticketOf(ctk3), 'ttmp/2001/01/01/XYZ-3--');
  const readers = new Map([
    ['ttmp/2001/01/01/XYZ-3--', ['apps/typed/test/readme.test.ts']],
    ['ttmp/2001/01/01/XYZ-8--', ['tools/uu/gates.sh']],
  ]);
  const t = affected(WS, [ctk3, 'ttmp/2001/01/02/XYZ-17--gate/log/01.md'], readers);
  assert.deepEqual([sorted(t.direct), t.all], [['apps/typed'], false]);
  assert.match(t.tickets[0]!, /named in apps\/typed\/test\/readme.test.ts/);
  assert.equal(affected(WS, ['ttmp/2001/01/01/XYZ-8--x/scripts/12.ts'], readers).all, true);
  // outside a git checkout nobody knows who reads a ticket folder: everything
  assert.equal(affected(WS, [ctk3], null).all, true);
  assert.equal(affected(WS, ['ttmp/notes.md'], null).all, false);
  const all = affected(WS, ['package-lock.json', 'apps/typed/src/a.ts']);
  assert.equal(all.all, true);
  assert.deepEqual(all.outside, ['package-lock.json']);
  assert.equal(all.dirs.size, WS.length);
  assert.equal(affected(WS, ['tools/uu/timed.sh']).all, true);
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

test('tiers: affected follows the workspaces; quick tests what changed and type-checks what it reaches', () => {
  const a = affected(WS, ['apps/wasm/src/x.ts']);
  const sel = select(SUITES, { tier: 'affected', affected: a, hostOf });
  const uu = names(sel, 'uu');
  assert.ok(uu.includes('spec/native') && uu.includes('test/apps/c') && uu.includes('corpus/c-testsuite/native') && uu.includes('bench'));
  assert.ok(uu.includes('realworld/cjson/native') && !uu.includes('spec/interp') && !uu.includes('corpus/c-testsuite/interp'));
  assert.ok(!uu.includes('test/packages/toolkit') && !uu.includes('test/apps/typed'));
  assert.ok(names(sel, 'bling').includes('spec/native'));
  const q = select(SUITES, { tier: 'quick', affected: a, hostOf: { x64: HOSTS['laptop']! } });
  assert.deepEqual(names(q, 'laptop').sort(), ['test/apps/wasm', 'typecheck/apps/c', 'typecheck/tools/bench']);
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
  assert.deepEqual(names(select(SUITES, { tier: 'quick', affected: typed, hostOf: laptop }), 'laptop'), ['test/apps/typed']);
  // a pattern that names no suite is refused, not an empty run that passes
  assert.throws(() => select(SUITES, { tier: 'quick', affected: typed, hostOf: laptop, only: ['typecheck/apps/typd'] }), /no such suite/);
});

const repo = new URL('../../..', import.meta.url).pathname;
test('this repository: the ticket script that apps/query\'s README test runs reaches apps/query', { skip: !isGit(repo) && 'not a git checkout (a gate copy)' }, () => {
  const readers = ticketReaders(repo);
  const ctk3 = [...readers.keys()].find(k => k.endsWith('/CTK-003--'));
  assert.ok(ctk3, 'apps/query/test/readme.test.ts names the CTK-003 folder');
  assert.ok(readers.get(ctk3)!.includes('apps/query/test/readme.test.ts'));
  const ws = [{ dir: 'apps/query', name: 'q', deps: [] }];
  assert.deepEqual(sorted(affected(ws, [`${ctk3}x/scripts/03-readme-blocks.mjs`], readers).direct), ['apps/query']);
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
