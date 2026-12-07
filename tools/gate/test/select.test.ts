// Affected selection on synthetic workspace graphs, the tiers, and the hosts of a run.

import assert from 'node:assert/strict';
import test from 'node:test';
import { hostMap } from '../gate.ts';
import { HOSTS } from '../hosts.ts';
import { affected, matches, select } from '../select.ts';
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

test('affected: ttmp and Markdown affect nothing; anything else outside the workspaces affects everything', () => {
  const none = affected(WS, ['ttmp/2026/12/06/CTK-017/log/01.md', 'apps/c/README.md', 'README.md', 'ttmp/x/scripts/a.ts']);
  assert.equal(none.all, false);
  assert.equal(none.dirs.size, 0);
  const all = affected(WS, ['package-lock.json', 'apps/typed/src/a.ts']);
  assert.equal(all.all, true);
  assert.deepEqual(all.outside, ['package-lock.json']);
  assert.equal(all.dirs.size, WS.length);
  assert.equal(affected(WS, ['tools/uu/gates.sh']).all, true);
});

const hostOf = { x64: HOSTS['uu']!, arm64: HOSTS['bling']! };
const names = (sel: ReturnType<typeof select>, host: string) => sel.runs.find(r => r.host.name === host)?.suites.map(s => s.name) ?? [];

test('tiers: full is every suite but the opt-in ones, on the host of each architecture', () => {
  const sel = select(SUITES, { tier: 'full', affected: null, hostOf });
  const uu = names(sel, 'uu');
  const bling = names(sel, 'bling');
  assert.ok(uu.includes('test/apps/c') && uu.includes('spec/rv32-emu') && uu.includes('corpus/torture/rv32emu') && uu.includes('bench'));
  assert.ok(!uu.includes('realworld') && !uu.some(n => n.startsWith('typecheck/')));
  assert.deepEqual(bling.sort(), ['bench', 'spec/native', 'spec/native-checked', 'test/apps/wasm']);
  assert.deepEqual(sel.notRun, []);
  // opt-in by --with or by naming it
  assert.ok(names(select(SUITES, { tier: 'full', affected: null, hostOf, with: ['realworld'] }), 'uu').includes('realworld'));
  assert.deepEqual(names(select(SUITES, { tier: 'full', affected: null, hostOf, only: ['realworld'] }), 'uu'), ['realworld']);
  // without an arm64 host, the arm64 runs are reported as not run
  const x64only = select(SUITES, { tier: 'full', affected: null, hostOf: { x64: HOSTS['uu']! } });
  assert.deepEqual(x64only.notRun.map(n => n.suite).sort(), ['bench', 'spec/native', 'spec/native-checked', 'test/apps/wasm']);
});

test('tiers: affected follows the workspaces; quick tests what changed and type-checks what it reaches', () => {
  const a = affected(WS, ['apps/wasm/src/x.ts']);
  const sel = select(SUITES, { tier: 'affected', affected: a, hostOf });
  const uu = names(sel, 'uu');
  assert.ok(uu.includes('spec/interp') && uu.includes('test/apps/c') && uu.includes('corpus/c-testsuite/interp') && uu.includes('bench'));
  assert.ok(!uu.includes('test/packages/toolkit') && !uu.includes('test/apps/typed'));
  assert.ok(names(sel, 'bling').includes('spec/native'));
  const q = select(SUITES, { tier: 'quick', affected: a, hostOf: { x64: HOSTS['laptop']! } });
  assert.deepEqual(names(q, 'laptop').sort(), ['test/apps/wasm', 'typecheck/apps/c', 'typecheck/tools/bench']);
  // nothing for docs
  assert.deepEqual(select(SUITES, { tier: 'affected', affected: affected(WS, ['ttmp/a.md']), hostOf }).runs, []);
  // a suite filter by prefix or glob
  assert.ok(matches('spec/native-checked', 'spec') && matches('corpus/torture/interp', 'corpus/*/interp') && !matches('spec2', 'spec'));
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
    for (const w of s.workspaces) assert.ok(WS.some(x => x.dir === w) || ['packages/rv32', 'apps/query', 'apps/tensor'].includes(w), `${s.name}: ${w}`);
  }
});
