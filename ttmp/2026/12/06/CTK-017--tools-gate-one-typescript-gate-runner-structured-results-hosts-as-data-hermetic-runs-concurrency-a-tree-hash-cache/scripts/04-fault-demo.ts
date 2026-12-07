// 04-fault-demo.ts — the gate's fault injection (tools/gate/test/faults.test.ts) as a printed run: every fault suite
// in one run on a made-up local host, and the gate's summary of it, for the diary and the report. Also an
// unreachable host, missing node_modules and an agent killed outright.
//   node ttmp/2026/12/06/CTK-017--*/scripts/04-fault-demo.ts

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runGate } from '../../../../../../tools/gate/gate.ts';
import { summary } from '../../../../../../tools/gate/report.ts';
import type { Host, Suite } from '../../../../../../tools/gate/types.ts';

const GATE = resolve(import.meta.dirname, '../../../../../../tools/gate');
const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-demo-'));
const repo = join(tmp, 'repo');
cpSync(GATE, join(repo, 'tools/gate'), { recursive: true, filter: src => !/\/(out|node_modules)(\/|$)/.test(src.slice(GATE.length)) });
writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'fake', private: true, workspaces: ['tools/gate'] }));
mkdirSync(join(repo, 'w'));
writeFileSync(join(repo, 'w', 'pass.test.mjs'), "import test from 'node:test';\ntest('passes', () => {});\ntest('skips', { skip: true }, () => {});\n");
writeFileSync(join(repo, 'w', 'fail.test.mjs'), "import test from 'node:test';\ntest('fails', () => { throw new Error('a failing test'); });\n");
for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'fake']]) execFileSync('git', ['-C', repo, '-c', 'user.email=g@t', '-c', 'user.name=g', ...a]);
const cpus = /^Cpus_allowed_list:\s*(\S+)$/m.exec(readFileSync('/proc/self/status', 'utf8'))![1]!;
// each allowed CPU a core of the fake host
const cores = cpus.split(',').flatMap(r => {
  const [a, b] = r.split('-').map(Number) as [number, number | undefined];
  return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => String(a + i));
});
const host = (o: Partial<Host> = {}): Host => ({ name: 'fake', arch: 'x64', root: join(tmp, 'host'), env: { CTK_THIRD_PARTY: join(tmp, 'third-party') }, cores: cores.slice(0, 4), slots: 1, copy: true, ...o });
const fake = (name: string, mode: string, o: Partial<Suite> = {}): Suite => ({
  name, what: name, cwd: '.', argv: ['node', 'tools/gate/test/fixtures/fake-runner.ts', mode, '{records}', join(tmp, `${name}.pid`)], report: 'records',
  arch: ['x64'], jobs: 1, minutes: 0.1, timeout: 1, workspaces: ['tools/gate'], expect: { a: { min: 5 } }, tiers: ['full'], ...o,
});
const run = async (suites: Suite[], h: Host, deps: 'none' | 'check' = 'none') =>
  console.log(`${summary(await runGate({ repo, tier: 'full', suites, hosts: { [h.name]: h }, hostNames: [h.name], out: join(tmp, 'out'), deps, noCache: true }))}\n`);
await run([
  fake('ok', 'ok', { expect: { a: { min: 5 }, b: { min: 5 } } }),
  fake('dead', 'die'), fake('silent', 'silent'), fake('garbage', 'garbage'),
  fake('failing', 'fail', { expect: { a: { min: 5 }, b: { min: 4 } } }), fake('below', 'below'),
  fake('hang', 'hang', { timeout: 0.05 }), fake('nodata', 'nodata'), fake('corpus', 'ok', { data: ['no-such-corpus/tests'] }),
  fake('spec', 'ok', { specData: true }),
  fake('tests', '', { argv: ['node', '--test', 'w/pass.test.mjs', 'w/fail.test.mjs'], report: 'node-test', expect: { 'checks-off': { min: 1 } } }),
], host());
await run([fake('ok', 'ok')], host({ copy: false }), 'check');
await run([fake('ok', 'ok')], host({ name: 'far', ssh: 'nobody@gate-test.invalid', root: '~/gate-test' }));
// an agent killed outright (the OOM killer, or SIGKILL): the host is lost; what it left is reaped and said
await run([fake('lost', 'orphan', { timeout: 10 })], host());
rmSync(tmp, { recursive: true, force: true });
