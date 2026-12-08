// config.test.ts — the loader (load.ts) and the configuration's API (config.ts): what a script may declare, how a
// later file changes an earlier one's declarations, what is refused and how the error names the file; and that this
// repository's .gate.d/ type-checks against the package's types.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { findRoot, listConfig, loadConfig, localName } from '../load.ts';
import type { Workspace } from '../select.ts';
import { REPO } from './repo.ts';

const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-config-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const WS: Workspace[] = [
  { dir: 'a', name: 'a', deps: [] },
  { dir: 'b', name: 'b', deps: ['a'] },
];

const SUITE = (name: string, over = '') =>
  `{ name: ${JSON.stringify(name)}, what: 'x', cwd: 'a', argv: ['node', 'x'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 1, workspaces: ['a'], expect: {}, tiers: ['full']${over} }`;

let n = 0;
/** a repository whose .gate.d/ holds these files (name → the body of `export default g => { … }`) */
function repo(files: Record<string, string>): string {
  const root = join(tmp, `r${n++}`);
  mkdirSync(join(root, '.gate.d'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"type":"module"}\n');
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, '.gate.d', name), body.startsWith('export') ? body : `export default g => {\n${body}\n};\n`);
  return root;
}
const load = (files: Record<string, string>) => loadConfig(repo(files), { workspaces: WS });

test('config: declare, replace and remove by name; a later file builds on an earlier one; origins say which', async () => {
  const c = await load({
    '10-s.mjs': `g.suite(${SUITE('s1')}); g.suite(${SUITE('s2')}); g.inputRule('a', ['!big/**']);`,
    '20-t.mjs': `g.suite.replace('s1', s => ({ ...s, jobs: 3 })); g.suite.remove('s2'); g.inputRule('a', ['!huge/**']); if (g.suite.get('s2')) throw new Error('still there');`,
    '30-pins.mjs': `g.dataPins(async root => ({ corpus: 'abc' }));`,
  });
  assert.deepEqual(c.suites.map(s => [s.name, s.jobs]), [['s1', 3]]);
  assert.deepEqual(c.origin.get('suite:s1'), { file: '20-t.mjs', files: ['10-s.mjs', '20-t.mjs'] });
  assert.deepEqual(c.inputRules, { a: ['!big/**', '!huge/**'] });
  assert.deepEqual(c.pins, { corpus: 'abc' });
  assert.equal(c.localHash, null);
  assert.match(c.hash, /^[0-9a-f]{16}$/);
});

test('config: what is refused, each error naming the file', async () => {
  const bad = async (files: Record<string, string>, re: RegExp) => assert.rejects(load(files), re);
  await bad({ '10-a.mjs': `g.suite(${SUITE('s')}); g.suite(${SUITE('s')});` }, /10-a\.mjs: suite s: declared already \(in 10-a\.mjs\); a later file changes it with suite\.replace/);
  await bad({ '10-a.mjs': `g.suite(${SUITE('s', ", colour: 'red'")});` }, /10-a\.mjs: suite s: .*colour/);
  await bad({ '10-a.mjs': `g.suite({ name: 's' });` }, /10-a\.mjs: suite s: .*what/);
  await bad({ '10-a.mjs': `g.suite(${SUITE('s', ", workspaces: ['nowhere']")});` }, /10-a\.mjs: suite s: nowhere is not a workspace/);
  await bad({ '10-a.mjs': `g.suite(${SUITE('s')}); g.suite.replace('s', x => ({ ...x, name: 't' }));` }, /replace may not rename it/);
  await bad({ '10-a.mjs': `g.suite.remove('s');` }, /10-a\.mjs: suite s: remove of a suite nobody declared/);
  await bad({ '10-a.mjs': `g.suite(${SUITE('s', ", fetch: ['spec']")});` }, /no fetch spec/);
  await bad({ '10-a.mjs': 'export const x = 1;\n' }, /10-a\.mjs: its default export is not a function/);
  await bad({ '10-a.mjs': 'throw new Error("boom");' }, /10-a\.mjs: boom/);
  await bad({ '10-a.mjs': 'export default g => {' }, /10-a\.mjs: /);
  const ev = (take: string, more = '') => `g.suite(${SUITE('s')}); g.event('test', { sentBy: 'a', runs: 'b', tier: null, mayTakeEverything: false, campaigns: 'none', timing: false, preemptible: false, take: [${take}]${more} });`;
  await bad({ '10-a.mjs': ev("{ suites: ['nothing/*'], when: 'reached', strength: 'required', why: 'w' }") }, /event test: nothing\/\* names no suite/);
  await bad({ '10-a.mjs': ev("{ suites: ['*'], when: 'reached', strength: 'required', why: 'w' }") }, /only an event that mayTakeEverything may/);
  await bad({ '10-a.mjs': ev("{ suites: ['s'], when: 'reached', strength: 'required', why: 'w' }", ", campaigns: 'sometimes'") }, /campaigns is none, once, unless-parts or all/);
  await bad({ '10-a.mjs': `g.inert(['ttmp']);` }, /a directory from the root, ending in \//);
  await bad({ '10-a.mjs': `g.dataPins(() => { throw new Error('no manifest'); });` }, /10-a\.mjs: dataPins: no manifest/);
  await bad({ '10-a.mjs': `g.server({ host: 'u', hosts: [], sshHosts: [], dir: 'd', socket: '/s', dashboard: { port: 'x' } });` }, /10-a\.mjs: server: dashboard is \{ port \} \(1-65535\) or false/);
});

test('load: numbered files in order (by number, then name), .local links in the sequence; a broken link is an error', () => {
  const root = repo({ '10-b.mjs': '', '10-a.ts': '', '9-x.js': '', '100-z.mts': '', 'lib.ts': '', 'notes.md': 'x' });
  mkdirSync(join(root, '.gate.d/sub'));
  mkdirSync(join(root, 'ticket'));
  writeFileSync(join(root, 'ticket/50-mine.ts'), 'export default () => {};\n');
  symlinkSync('../ticket/50-mine.ts', join(root, '.gate.d/50-mine.local.ts'));
  const l = listConfig(root);
  assert.deepEqual(l.files.map(f => [f.name, f.local, f.target ?? null]), [
    ['9-x.js', false, null],
    ['10-a.ts', false, null],
    ['10-b.mjs', false, null],
    ['50-mine.local.ts', true, 'ticket/50-mine.ts'],
    ['100-z.mts', false, null],
  ]);
  assert.deepEqual(l.ignored, ['lib.ts (not NN-name.{js,ts,mjs,mts})', 'notes.md (not NN-name.{js,ts,mjs,mts})', 'sub/ (a directory: not loaded)']);
  symlinkSync('../ticket/gone.ts', join(root, '.gate.d/60-gone.local.ts'));
  assert.throws(() => listConfig(root), /60-gone\.local\.ts points at \.\.\/ticket\/gone\.ts, which does not exist/);
  assert.equal(localName('ticket/50-mine.ts'), '50-mine.local.ts');
  assert.throws(() => localName('ticket/mine.ts'), /not NN-name/);
  assert.equal(findRoot(join(root, 'ticket')), root);
});

test('load: a .local file is part of the configuration\'s identity (localHash), and a changed file is loaded again', async () => {
  const root = repo({ '10-s.mjs': `g.suite(${SUITE('s')});` });
  const a = await loadConfig(root, { workspaces: WS });
  writeFileSync(join(root, '.gate.d/20-more.local.mjs'), `export default g => { g.suite.replace('s', x => ({ ...x, jobs: 2 })); };\n`);
  const b = await loadConfig(root, { workspaces: WS });
  assert.equal(b.suites[0]!.jobs, 2);
  assert.match(b.localHash ?? '', /^[0-9a-f]{16}$/);
  assert.notEqual(a.hash, b.hash);
  writeFileSync(join(root, '.gate.d/20-more.local.mjs'), `export default g => { g.suite.replace('s', x => ({ ...x, jobs: 4 })); };\n`);
  const c = await loadConfig(root, { workspaces: WS });
  assert.equal(c.suites[0]!.jobs, 4, 'the new content, not the module cache');
  assert.notEqual(c.localHash, b.localHash);
});

test("this repository's .gate.d/ type-checks against the package's types", () => {
  const tsc = join(REPO, 'node_modules/.bin/tsc');
  execFileSync(tsc, ['-p', join(REPO, '.gate.d/tsconfig.json')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
});

// ------------------------------------------------------------------ composition (CTK-033 D0)

const EVENT = (take: string) =>
  `g.event('test', { sentBy: 'a', runs: 'b', tier: null, mayTakeEverything: false, campaigns: 'none', timing: false, preemptible: false, take: [${take}] });`;
const OWN = "{ suites: ['s1'], when: 'reached', strength: 'required', why: 'its own row' }";
const JOIN = "g.suite(" + SUITE('s2') + "); g.join('test', { suites: ['s2'], when: 'reached', strength: 'recommended', why: 'joined' });";

test('config: g.join adds a row to an event from a file of any number, after its own rows; its file is known', async () => {
  const at = async (name: string) => load({ '10-s.mjs': `g.suite(${SUITE('s1')}); ${EVENT(OWN)}`, [name]: JOIN, '50-r.mjs': `g.event.replace('test', p => ({ ...p, runs: 'c' }));` });
  const early = await at('05-join.mjs');
  const late = await at('95-join.mjs');
  // the same rows in the same order whatever the joining file's number: its own rows first, as the last replace left them
  assert.deepEqual(early.events, late.events);
  assert.deepEqual(late.events.test!.take.map(t => [t.suites.join(), t.why]), [['s1', 'its own row'], ['s2', 'joined']]);
  assert.equal(late.events.test!.runs, 'c');
  assert.deepEqual(late.joins.map(j => [j.event, j.file]), [['test', '95-join.mjs']]);
  assert.equal(late.origin.get('join:test:0')?.file, '95-join.mjs');
  // joins are not visible while the files load
  await load({ '05-j.mjs': JOIN, '10-s.mjs': `g.suite(${SUITE('s1')}); ${EVENT(OWN)} if (g.event.get('test').take.length !== 1) throw new Error('a join is visible');` });
});

test('config: a join to an event nobody declares, or naming no suite, fails with the event and the file', async () => {
  const bad = async (files: Record<string, string>, re: RegExp) => assert.rejects(load(files), re);
  await bad({ '45-j.mjs': JOIN }, /45-j\.mjs: join test: no file declares event test \(events: none\)/);
  await bad({ '10-s.mjs': `g.suite(${SUITE('s1')}); ${EVENT(OWN)}`, '45-j.mjs': JOIN, '95-gone.mjs': "g.event.remove('test');" }, /45-j\.mjs: join test: no file declares event test/);
  await bad({ '10-s.mjs': `g.suite(${SUITE('s1')}); ${EVENT(OWN)}`, '45-j.mjs': "g.join('test', { suites: ['nothing/*'], when: 'reached', strength: 'required', why: 'w' });" }, /45-j\.mjs: join test: nothing\/\* names no suite/);
  await bad({ '10-s.mjs': `g.suite(${SUITE('s1')}); ${EVENT(OWN)}`, '45-j.mjs': "g.join('test', { suites: ['*'], when: 'rest', strength: 'required', why: 'w' });" }, /45-j\.mjs: join test: a row takes `\*` rest, which selects every suite/);
  await bad({ '45-j.mjs': "g.join('tset', { suites: ['s'], when: 'reached', strength: 'required', why: 'w' });" }, /45-j\.mjs: join tset: no event tset \(test, checkpoint/);
  await bad({ '45-j.mjs': "g.join('test', { suites: ['s'], when: 'reached', strength: 'required' });" }, /45-j\.mjs: join test, its row: `why` is required/);
  // replace still needs the event declared before it, and now says what to do instead
  await bad({ '45-r.mjs': "g.event.replace('test', p => p);", '90-e.mjs': `g.suite(${SUITE('s1')}); ${EVENT(OWN)}` }, /45-r\.mjs: event test: replace of an event no file before this one declared \(files load by number; to add a suite to an event from a file of any number: g\.join\('test', row\)\)/);
});
