// The real-world harness (apps/c/realworld) on a tiny project of our own (test/realworld/tiny-1.0, two C files, a
// data file, and our configuration header in test/realworld/ours): packed into a tarball here and fetched through a
// file: URL, so nothing goes to the network. Checks the sha256 refusal, the extraction, ctk-c's build, the runs in
// fresh directories on interp, rv32emu and (with cc) native, a failing check with its first difference, the reference
// build when clang and rust-lld are there, and the report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { campaign, campaignItems } from '../realworld/realworld.ts';
import { Items } from '@go-go-golems/ctk-wasm/items';
import { fetchProject, sha256 } from '../realworld/fetch.ts';
import { loadProject, programs } from '../realworld/manifest.ts';
import type { Engine, Manifest } from '../realworld/manifest.ts';
import { haveReference } from '../realworld/build.ts';
import { report } from '../realworld/report.ts';
import { classifyCompileError } from '../realworld/classify.ts';
import { judge, runTask } from '../realworld/run.ts';
import type { Project } from '../realworld/manifest.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram } from '../src/index.ts';
import { writeProgram } from '../src/run/midfile.ts';
import { hosted } from '../libc/library.ts';

const here = join(dirname(fileURLToPath(import.meta.url)), 'realworld');

const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return process.platform === 'linux' && process.arch === 'x64';
  } catch {
    return false;
  }
})();

/** a scratch area: the tarball, a manifests directory with tiny/ (manifest + our files), a third-party directory */
function setup(sha?: string) {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-realworld-'));
  const tarball = join(tmp, 'tiny-1.0.tar.gz');
  execFileSync('tar', ['-czf', tarball, '-C', here, 'tiny-1.0']);
  const manifests = join(tmp, 'manifests');
  cpSync(join(here, 'ours'), join(manifests, 'tiny'), { recursive: true });
  const m: Manifest = {
    name: 'tiny',
    rung: 0,
    title: 'Tiny',
    version: '1.0',
    licence: 'MIT (ours)',
    homepage: 'apps/c/test/realworld',
    archives: [{ url: `file://${tarball}`, sha256: sha ?? sha256(tarball) }],
    root: 'tiny-1.0',
    include: ['ours:'],
    defines: { TINY_GREETING: '"tiny"' },
    programs: [
      {
        name: 'tiny',
        sources: ['*.c'],
        runs: [
          { name: 'count', files: [{ from: 'data' }], check: { stdoutContains: ['words: 5'], reference: true, outputs: ['out.txt'] } },
          { name: 'sum', args: ['sum', 'a', 'b'], stdin: 'ours:input.txt', check: { stdoutContains: ['tiny: sum 46 of 2 arguments'], reference: true } },
          { name: 'wrong', files: [{ from: 'data' }], check: { stdoutContains: ['words: 6'] } },
          { name: 'nofiles', check: { exit: 1 }, engines: ['interp'] },
        ],
      },
    ],
    workarounds: [{ define: 'TINY_GREETING', what: 'the greeting', why: 'a test of the report' }],
  };
  writeFileSync(join(manifests, 'tiny', 'manifest.json'), JSON.stringify(m, null, 1));
  const tp = join(tmp, 'third_party');
  return { tmp, tarball, manifests, tp, m };
}

test('fetch refuses an archive whose sha256 differs, deletes it and extracts nothing', () => {
  const s = setup('0'.repeat(64));
  try {
    const p = loadProject('tiny', { dir: s.manifests, thirdParty: s.tp });
    assert.throws(() => fetchProject(p, { thirdParty: s.tp }), /sha256 [0-9a-f]{64}, the manifest says 0{64}; the archive was deleted/);
    assert.ok(!existsSync(join(s.tp, 'archives', 'tiny-1.0.tar.gz')));
    assert.ok(!existsSync(p.extract));
    assert.throws(() => fetchProject(p, { thirdParty: s.tp, offline: true }), /is not downloaded \(offline\)/);
  } finally {
    rmSync(s.tmp, { recursive: true, force: true });
  }
});

test('patches: applied to the extraction (its directory named by their hash), and a patch that fails extracts nothing', () => {
  const s = setup();
  try {
    const diff = (from: string, to: string) => `--- a/util.h\n+++ b/util.h\n@@ -1 +1 @@\n-${from}\n+${to}\n`;
    const first = readFileSync(join(here, 'tiny-1.0', 'util.h'), 'utf8').split('\n')[0];
    writeFileSync(join(s.manifests, 'tiny', 'port.patch'), diff(first, '/* patched */'));
    writeFileSync(join(s.manifests, 'tiny', 'manifest.json'), JSON.stringify({ ...s.m, patches: ['ours:port.patch'] }));
    const p = loadProject('tiny', { dir: s.manifests, thirdParty: s.tp });
    assert.match(p.extract, /tiny-1\.0-patched-[0-9a-f]{12}$/);
    fetchProject(p, { thirdParty: s.tp });
    assert.equal(readFileSync(join(p.src, 'util.h'), 'utf8').split('\n')[0], '/* patched */');
    // another patch is another extraction; one that does not apply leaves none
    writeFileSync(join(s.manifests, 'tiny', 'port.patch'), diff('no such line', 'x'));
    const q = loadProject('tiny', { dir: s.manifests, thirdParty: s.tp });
    assert.notEqual(q.extract, p.extract);
    assert.throws(() => fetchProject(q, { thirdParty: s.tp }), /port\.patch does not apply/);
    assert.ok(!existsSync(q.extract));
  } finally {
    rmSync(s.tmp, { recursive: true, force: true });
  }
});

test('the manifest: each, patterns, and the checks of loadProject', () => {
  const s = setup();
  try {
    const p = loadProject('tiny', { dir: s.manifests, thirdParty: s.tp });
    assert.equal(p.src, join(s.tp, 'tiny-1.0', 'tiny-1.0'));
    assert.deepEqual(
      programs({ ...s.m, programs: [{ name: 'p-{}', each: ['a', 'b'], sources: ['{}.c'], runs: [{ name: 'r', check: {} }] }] }).map(x => [x.name, x.sources[0]]),
      [['p-a', 'a.c'], ['p-b', 'b.c']],
    );
    writeFileSync(join(s.manifests, 'tiny', 'manifest.json'), JSON.stringify({ ...s.m, archives: [{ url: 'https://x/y.tgz', sha256: 'abc' }] }));
    assert.throws(() => loadProject('tiny', { dir: s.manifests }), /a URL and a sha256/);
  } finally {
    rmSync(s.tmp, { recursive: true, force: true });
  }
});

test('failure classes of compile errors', () => {
  assert.equal(classifyCompileError("a.c:3:5: error: variable length arrays are not supported"), 'refused feature');
  assert.equal(classifyCompileError("a.c:1:10: error: 'signal.h' file not found"), 'missing library function');
  assert.equal(classifyCompileError("a.c:9:2: error: undefined reference to 'strsignal'"), 'link error');
  assert.equal(classifyCompileError("a.c:9:2: error: undefined reference to 'getopt'"), 'missing library function');
  assert.equal(classifyCompileError("a.c:9:2: error: duplicate definition of 'f' (first defined at b.c:1:5)"), 'link error');
  assert.equal(classifyCompileError('a.c:1:1: error: internal: no table slot'), 'compiler crash');
  assert.equal(classifyCompileError("a.c:1:1: error: expected ';'"), 'compile error');
});

test('judge: stdoutEquals (a stdoutFile, MicroPython\'s .exp) wants all of stdout', () => {
  const raw = (stdout: string) => ({ code: 0, signal: null, timedOut: false, stdout: Buffer.from(stdout), stderr: Buffer.from(''), ms: 1 });
  const run = { name: 'r', check: { exit: 0, stdoutFile: 'tests/a.py.exp', stdoutEquals: 'a\nb\n' } };
  assert.equal(judge(run, raw('a\nb\n'), '/nonexistent', null).status, 'pass');
  const v = judge(run, raw('a\nb\nc\n'), '/nonexistent', null);
  assert.equal(v.status, 'fail');
  assert.match(v.detail!, /^stdout differs from tests\/a\.py\.exp/);
});

test('judge: stderrEmpty fails a run that wrote to stderr, whatever its exit code', () => {
  const raw = (stderr: string) => ({ code: 0, signal: null, timedOut: false, stdout: Buffer.from('ok\n'), stderr: Buffer.from(stderr), ms: 1 });
  const run = { name: 'r', check: { exit: 0, stderrEmpty: true } };
  assert.equal(judge(run, raw(''), '/nonexistent', null).status, 'pass');
  const v = judge(run, raw('Error: assertion failed\n    at f\n'), '/nonexistent', null);
  assert.equal(v.status, 'fail');
  assert.equal(v.detail, 'stderr: Error: assertion failed');
  assert.equal(judge({ name: 'r', check: { exit: 0 } }, raw('noise\n'), '/nonexistent', null).status, 'pass');
});

test('judge: stderrContains (Doom reports its timedemo through I_Error, on stderr, and exits with 255)', () => {
  const raw = (stderr: string, code = 255) => ({ code, signal: null, timedOut: false, stdout: Buffer.from('final 3 0badf00d\n'), stderr: Buffer.from(stderr), ms: 1 });
  const run = { name: 'r', check: { exit: 255, stdoutContains: ['final 3 0badf00d'], stderrContains: ['timed 2 gametics in 3 realtics'] } };
  assert.equal(judge(run, raw('timed 2 gametics in 3 realtics (23.333334 fps)\n\n'), '/nonexistent', null).status, 'pass');
  const v = judge(run, raw('timed 2 gametics in 4 realtics (17.500000 fps)\n'), '/nonexistent', null);
  assert.equal(v.status, 'fail');
  assert.equal(v.detail, 'stderr lacks "timed 2 gametics in 3 realtics"');
  assert.equal(judge(run, raw('timed 2 gametics in 3 realtics\n', 0), '/nonexistent', null).detail, 'exit 0, expected 255: timed 2 gametics in 3 realtics');
});

test('the campaign on the tiny project: fetch, build, runs on the engines, judgement, report', async () => {
  const s = setup();
  try {
    const engines: Engine[] = ['interp', ...(hasCC ? (['native'] as const) : []), 'rv32emu', 'v8'];
    const lines: string[] = [];
    const work = join(s.tmp, 'work');
    const res = await campaign({ manifests: s.manifests, thirdParty: s.tp, work, engines, jobs: 4, log: l => lines.push(l) });
    assert.equal(res.projects.length, 1);
    const prog = res.projects[0].programs[0];
    assert.ok(prog.ctkc.ok, prog.ctkc.error);
    assert.ok(prog.ctkc.lines! > 30, `lines ${prog.ctkc.lines}`);
    const ref = haveReference() && hasCC; // the reference runs on the native engine
    assert.equal(!!prog.ref?.ok, ref, prog.ref?.error);
    const [count, sum, wrong, nofiles] = prog.runs;
    for (const e of engines) {
      assert.equal(count.verdicts[e]!.status, 'pass', `${e}: ${count.verdicts[e]!.detail}`);
      assert.equal(count.verdicts[e]!.reference, ref ? 'same' : 'none');
      assert.equal(readFileSync(join(work, 'tiny', 'tiny', 'count', e, 'root', 'out.txt'), 'latin1'), '5 words, checksum 0701183e\n');
      assert.equal(sum.verdicts[e]!.status, 'pass', `${e}: ${sum.verdicts[e]!.detail}`);
      assert.equal(wrong.verdicts[e]!.class, 'wrong output');
      assert.match(wrong.verdicts[e]!.detail!, /stdout lacks "words: 6"/);
    }
    assert.deepEqual(Object.keys(nofiles.verdicts).filter(k => k !== 'ref'), ['interp']);
    assert.equal(nofiles.verdicts.interp!.status, 'pass');
    if (ref) assert.equal(count.verdicts.ref!.status, 'pass');
    // the results are on disk, and the report says what happened
    const saved = JSON.parse(readFileSync(join(work, 'results.json'), 'utf8'));
    assert.equal(saved.projects[0].programs[0].runs.length, 4);
    const md = report(res);
    assert.match(md, new RegExp(`\\| Tiny \\| 1\\.0 \\| 1 \\| 3/4 \\(1 wrong output\\)`));
    assert.match(md, /\| Tiny \| tiny \| wrong \| interp \| wrong output \| stdout lacks/);
    assert.match(md, /\| Tiny \| -DTINY_GREETING \| the greeting \| a test of the report \|/);
    // a second fetch reuses the archive and the extraction
    const again = fetchProject(loadProject('tiny', { dir: s.manifests, thirdParty: s.tp }), { thirdParty: s.tp, offline: true });
    assert.ok(again.log.some(l => l.startsWith('extracted already')));
    // items (the gate's job contract): the runs asked for, one line each as it is judged; an unknown item an error
    const opts = { manifests: s.manifests, thirdParty: s.tp, engines: ['interp'] as Engine[], reference: false };
    assert.deepEqual(campaignItems(opts), ['tiny/interp/tiny/count', 'tiny/interp/tiny/sum', 'tiny/interp/tiny/wrong', 'tiny/interp/tiny/nofiles']);
    const results = join(s.tmp, 'items.jsonl');
    await campaign({ ...opts, work: join(s.tmp, 'work-items'), jobs: 2, log: () => {}, items: new Items(['tiny/interp/tiny/count', 'tiny/interp/tiny/wrong', 'tiny/interp/tiny/nonesuch'], results) });
    const got = readFileSync(results, 'utf8').trim().split('\n').map(l => JSON.parse(l) as { item: string; key: string; outcome: string; error?: string });
    assert.deepEqual(
      got.map(l => [l.item, l.key, l.outcome]).sort(),
      [
        ['tiny/interp/tiny/count', 'tiny/interp', 'pass'],
        ['tiny/interp/tiny/nonesuch', 'tiny/interp', 'error'],
        ['tiny/interp/tiny/wrong', 'tiny/interp', 'fail'],
      ],
    );
    assert.match(got.find(l => l.item.endsWith('/wrong'))!.error!, /^wrong output: stdout lacks "words: 6"/);
  } finally {
    rmSync(s.tmp, { recursive: true, force: true });
  }
});

test("the interpreter's UBError is its own class: undefined behaviour", async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-realworld-ub-'));
  try {
    // Embench's rand_beebs with a 32-bit long: the signed product overflows (an nsw multiplication), and its result is stored
    const src = 'static long seed = 12345;\nint main(void) { seed = (seed * 1103515245L + 12345) & 0x7fffffff; return 0; }\n';
    const module = join(tmp, 'ub.mid');
    writeProgram(module, compileProgram([{ path: join(tmp, 'ub.c'), text: src }], { ...hosted([tmp]) }).program);
    const p = { m: {}, ours: tmp, extract: tmp, src: tmp } as unknown as Project;
    const run = { name: 'ub', check: { exit: 0 } };
    const raw = await runTask({ p, program: 'ub', run, engine: 'interp', module, dir: join(tmp, 'run') });
    const v = judge(run, raw, join(tmp, 'run'), null);
    assert.equal(v.class, 'undefined behaviour', raw.stderr.toString());
    assert.match(v.detail!, /^UBError: i32\.store: operand 1 is poison/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the v8 engine: exit codes through proc_exit, files in the run directory, and a trap', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-realworld-v8-'));
  try {
    const src =
      '#include <stdio.h>\n#include <stdlib.h>\nint main(int argc, char **argv) {\n  if (argc > 1) __builtin_trap();\n' +
      '  FILE *f = fopen("out.txt", "w"); fputs("from v8\\n", f); fclose(f);\n  printf("hello %s\\n", argv[0]);\n  exit(7);\n}\n';
    const module = join(tmp, 'v8.wasm');
    writeFileSync(module, wasmBinary(compileProgram([{ path: join(tmp, 'v8.c'), text: src }], { ...hosted([tmp]) }).program));
    const p = { m: {}, ours: tmp, extract: tmp, src: tmp } as unknown as Project;
    const ok = { name: 'ok', check: { exit: 7, stdoutContains: ['hello v8'] } };
    const raw = await runTask({ p, program: 'v8', run: ok, engine: 'v8', module, dir: join(tmp, 'ok') });
    assert.equal(judge(ok, raw, join(tmp, 'ok'), null).status, 'pass', raw.stderr.toString());
    assert.equal(readFileSync(join(tmp, 'ok', 'root', 'out.txt'), 'latin1'), 'from v8\n');
    const trap = { name: 'trap', args: ['x'], check: { exit: 0 } };
    const raw2 = await runTask({ p, program: 'v8', run: trap, engine: 'v8', module, dir: join(tmp, 'trap') });
    const v = judge(trap, raw2, join(tmp, 'trap'), null);
    assert.equal(v.class, 'trap', raw2.stderr.toString());
    assert.equal(raw2.code, 134);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('rv32Steps: the RV32 emulator stops a run after the given number of instructions', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-realworld-steps-'));
  try {
    // 100,000 iterations of a loop: far more than 1,000 instructions, far fewer than the default 2e9
    const src = 'int main(void) { volatile unsigned s = 0; for (unsigned i = 0; i < 100000; i++) s += i; return s == 704982704u ? 0 : 1; }\n';
    const module = join(tmp, 'steps.mid');
    writeProgram(module, compileProgram([{ path: join(tmp, 'steps.c'), text: src }], { ...hosted([tmp]) }).program);
    const p = { m: {}, ours: tmp, extract: tmp, src: tmp } as unknown as Project;
    const task = (rv32Steps?: number) => ({ p, program: 'steps', run: { name: 'steps', check: { exit: 0 }, rv32Steps }, engine: 'rv32emu' as const, module, dir: join(tmp, `run-${rv32Steps ?? 'default'}`) });
    const limited = await runTask(task(1000));
    assert.notEqual(limited.code, 0);
    assert.match(limited.stderr.toString(), /the call stopped \(limit\) after 1000 instructions/);
    const free = await runTask(task());
    assert.equal(free.code, 0, free.stderr.toString());
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
