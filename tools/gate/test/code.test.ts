// code.test.ts — the gate's code as a hash, what a submission does when the server runs other code, and `server up`
// keeping a running server's code (CTK-033 B4).
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { TOOL_DIR } from '../load.ts';
import { codeCheck, gateCode, isGateCode } from '../src/code.ts';
import { serverCommand } from '../src/deploy.ts';
import type { ServerExec } from '../src/deploy.ts';
import { CONFIG } from './repo.ts';

const tmp = mkdtempSync(join(tmpdir(), 'gate-code-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

test('the gate code hash covers what the server and executors run, not tests, docs, examples or the simulator', () => {
  const copy = join(tmp, 'gate');
  cpSync(TOOL_DIR, copy, { recursive: true, filter: s => !s.includes('/node_modules') });
  const base = gateCode(copy);
  assert.equal(gateCode(TOOL_DIR), base, 'a copy hashes as the original');
  appendFileSync(join(copy, 'test/code.test.ts'), '\n// a test changed\n');
  appendFileSync(join(copy, 'docs/cli.md'), '\na doc changed\n');
  appendFileSync(join(copy, 'README.md'), '\n');
  writeFileSync(join(copy, 'sim/x.ts'), '// the simulator\n');
  assert.equal(gateCode(copy), base);
  appendFileSync(join(copy, 'src/scheduler.ts'), '\n// the scheduler changed\n');
  assert.notEqual(gateCode(copy), base);
  assert.deepEqual(['src/remote.ts', 'job.ts', 'dash/page.js', 'package.json', 'test/x.ts', 'docs/a.md', 'README.md', 'sim/run.ts', 'examples/request.json'].map(isGateCode), [true, true, true, true, false, false, false, false, false]);
});

test('a submission: nothing when the codes match; a warning otherwise; pr and integrate refuse when they change the gate (CTK-033 B4)', () => {
  const X = 'a'.repeat(64);
  const Y = 'b'.repeat(64);
  assert.deepEqual(codeCheck({ event: 'pr', server: X, mine: X, changesGate: true }), {});
  assert.deepEqual(codeCheck({ event: 'test', server: X, mine: Y, changesGate: true }), { warn: "the server runs gate code aaaaaaaaaaaa; this tree's tools/gate is bbbbbbbbbbbb: its scheduler and executors are not this tree's" });
  assert.deepEqual(codeCheck({ event: 'pr', server: X, mine: Y, changesGate: true }), { refuse: "pr: this branch changes tools/gate and the server runs other gate code aaaaaaaaaaaa; this tree's is bbbbbbbbbbbb: npm run gate -- server down, then server up from this tree" });
  assert.ok(codeCheck({ event: 'integrate', server: null, mine: Y, changesGate: true }).refuse?.includes('gate code it does not name (a server started before CTK-033)'));
  // a pr that does not touch the gate is judged by whatever scheduler runs it: a warning only
  assert.ok(codeCheck({ event: 'pr', server: X, mine: Y, changesGate: false }).warn);
});

test('server up copies nothing while a server runs, and copies before it starts one (CTK-033 B4)', async () => {
  const calls: string[] = [];
  const exec = (running: boolean): ServerExec => ({
    ssh: (target, cmd) => {
      calls.push(`ssh ${target}`);
      return { stdout: running && cmd.includes('server.pid') ? '4242\n' : '', stderr: '', status: 0 };
    },
    run: async argv => {
      calls.push(argv[0]!);
      return { code: 0, err: '' };
    },
  });
  const said: string[] = [];
  assert.equal(await serverCommand(['up'], CONFIG, exec(true), l => said.push(l)), 0);
  assert.ok(!calls.includes('rsync'), calls.join(', '));
  assert.match(said.join('\n'), /^the server runs \(pid 4242\); server up copied nothing, so \S+ is the code it runs/);
  calls.length = 0;
  await serverCommand(['up'], CONFIG, exec(false), l => said.push(l));
  assert.ok(calls.indexOf('rsync') > calls.indexOf(`ssh ${CONFIG.hosts[CONFIG.server!.host]!.ssh}`), 'the pid is asked first, then the code copied');
  assert.equal(calls.filter(c => c === 'rsync').length, 2 * new Set([CONFIG.server!.host, ...CONFIG.server!.hosts]).size);
});
