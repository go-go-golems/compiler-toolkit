// 40-csmith.ts — Csmith differential testing of ctk-c (CTK-011 P3). For each seed: Csmith writes a random C program
// without undefined behaviour that prints a checksum of its globals; gcc builds it natively at -O0 and at -O2 and,
// separately, at -O0 with -fsanitize=undefined,address. The two plain builds must print the same, and the sanitized
// one must run clean, else the program is discarded as suspect. That output is the reference. ctk-c then compiles it to
// mid (CTK-015 phase 3: one pipeline, no -O levels; the program is a .mid file, apps/c/src/midfile.ts) and runs it on
// mid's interpreter and natively (apps/wasm's native backend from mid with apps/c's WASI host), and every K-th seed also
// on the RV32 emulator; each run must print the reference. A run that stops with mid's UBError is a finding of its own
// (status `ub`): the program has no undefined behaviour, so the front end gave mid a fact the program does not keep.
//
// The generated programs are ours, not downloads, so they may be compiled and run natively. Csmith's runtime headers
// come from Ubuntu's libcsmith-dev package (41-csmith-runtime.sh fetches them into $CTK_THIRD_PARTY). Each program
// runs with the argument "1", which makes Csmith's main print the checksum after each global, so the first line that
// differs names a variable.
//
//   batch:      node --conditions=ctk-source --stack-size=4000 40-csmith.ts [--count N] [--start SEED] [--jobs J≤4]
//                  [--work DIR] [--rv32-every K] [--engines interp,native] [--slow MS] [--native-timeout MS]
//                  [--csmith-opts "…"] [--keep]
//   one seed:   … 40-csmith.ts --seed S [--csmith-opts "…"]       (reproduces a finding; prints every run's verdict)
//   one file:   … 40-csmith.ts --one FILE.c --engine interp|native|rv32emu
//                  (compiles and runs FILE.c with ctk-c, prints its stdout; for the reduction's interestingness test)
//
// The summary (WORK/summary.json, and printed): generated, discarded (why), agreed, differed, UBError, ctk-c crashed,
// ctk-c refused (by reason), ctk-c timed out. A program's directory (WORK/seed-S/) is kept when it is a finding (differed or
// crashed) or with --keep; it holds prog.c, the outputs, result.json and repro.sh, the one command that reproduces it.

import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram, CError, decodeSource } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { buildWasiHost, compileNative, NATIVE_OUT } from '../../../../../../apps/c/src/native.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';
import { runRv32Emu } from '../../../../../../apps/c/src/rv32emu.ts';
import { readProgram, writeProgram } from '../../../../../../apps/c/src/midfile.ts';
import type { MidProgram } from '../../../../../../apps/c/src/lower.ts';
import { INCLUDE_DIR, LIBC_DIR } from '../../../../../../apps/c/src/resolve.ts';
import { compile as compileWasmBinary } from '../../../../../../apps/wasm/src/runtime.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';
import { pool, waitForQuietMachine } from '../../../05/CTK-008--apps-c-a-c-compiler-on-the-toolkit-c-to-webassembly-run-by-our-wasm-compiler-x86-64-rv32-and-by-outside-engines/scripts/11-corpus.ts';

const here = dirname(fileURLToPath(import.meta.url));
const self = fileURLToPath(import.meta.url);
export const repo = resolve(here, '../../../../../..');
export const thirdParty = process.env['CTK_THIRD_PARTY'] ?? resolve(repo, '..', '_third_party');
export const runtimeDir = join(thirdParty, 'csmith-runtime', 'x', 'usr', 'include', 'csmith');
const NODE = [process.execPath, '--conditions=ctk-source', '--stack-size=4000'];

/**
 * Csmith's options for every program, beyond its defaults. Each option ctk-c cannot take is listed here with the
 * reason (none at the moment: see the diary, 04-diary-fuzz.md, for what each default generates and how ctk-c fares).
 */
export const CSMITH_OPTS: string[] = [];

const argv = process.argv.slice(2);
const has = (f: string) => argv.includes(f);
const opt = (f: string, d: string) => (has(f) ? argv[argv.indexOf(f) + 1] : d);

// ------------------------------------------------------------------ child processes
/** run a command with a timeout; output capped at 16 MiB */
interface Run {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  ms: number;
}
function run(cmd: string, args: string[], timeout: number, cwd?: string): Promise<Run> {
  return new Promise(res => {
    const t0 = Date.now();
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], cwd });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    const cap = (list: Buffer[]) => (b: Buffer) => {
      size += b.length;
      if (size < 1 << 24) list.push(b);
    };
    child.stdout.on('data', cap(out));
    child.stderr.on('data', cap(err));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeout);
    child.on('error', e => err.push(Buffer.from(String(e))));
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      res({ code, signal, timedOut, ms: Date.now() - t0, stdout: Buffer.concat(out).toString('latin1'), stderr: Buffer.concat(err).toString('latin1') });
    });
  });
}

// ------------------------------------------------------------------ child modes
/** --prepare DIR: compile DIR/prog.c with ctk-c to DIR/ctk.mid */
function prepare(dir: string): void {
  const file = join(dir, 'prog.c');
  const resolveInc = fileResolver([runtimeDir], { hosted: true });
  const libc = libcSources();
  const t0 = Date.now();
  let out: Record<string, unknown>;
  try {
    const r = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc });
    writeProgram(join(dir, 'ctk.mid'), r.program);
    out = { ok: true, ms: Date.now() - t0, values: r.program.ir.size };
  } catch (e) {
    out = e instanceof CError ? { ok: false, refused: e.message.split('\n')[0] } : { ok: false, crashed: String((e as Error).stack ?? e).split('\n').slice(0, 6).join('\n') };
  }
  writeFileSync(join(dir, 'prepare.json'), JSON.stringify(out, null, 1));
}

/** a program to run: ctk-c's (.mid), or a Wasm binary (clang's reference, clang.wasm) translated to mid */
const loadProgram = (file: string): MidProgram => (file.endsWith('.mid') ? readProgram(file) : compileWasmBinary(new Uint8Array(readFileSync(file))));

/**
 * --native FILE.mid: apps/wasm's native backend on the program, linked to FILE's name with .so. A child of its own with
 * its own timeout: the backend's register allocator takes minutes on some of Csmith's large functions
 * (04-diary-fuzz.md).
 */
function native(file: string): void {
  try {
    compileNative(readProgram(file), file.replace(/\.mid$/, '.so'), NATIVE_OUT);
  } catch (e) {
    process.stderr.write(`x86-64 backend: ${String((e as Error).message ?? e).split('\n')[0]}\n`);
    process.exitCode = 2;
  }
}

// ------------------------------------------------------------------ one program
export interface Verdict {
  seed: number;
  csmith: string[];
  status: 'discarded' | 'agreed' | 'differed' | 'ub' | 'crashed' | 'refused' | 'timeout';
  reason: string;
  /** per run (gcc-O0, gcc-O2, ubsan, ctk-interp, …): a short outcome */
  runs: Record<string, string>;
  ms: Record<string, number>;
  repro: string;
}

const TIMEOUT = { gcc: 120000, native: 20000, interp: 120000, rv32emu: 240000, prepare: 120000 };

/** the reference and ctk-c's runs of one seed, in `dir` */
async function check(seed: number, dir: string, o: { csmith: string[]; engines: string[]; rv32: boolean; slow: number; host: string; nativeTimeout: number; work: string }): Promise<Verdict> {
  mkdirSync(dir, { recursive: true });
  const csmithArgs = ['--seed', String(seed), ...o.csmith, '-o', join(dir, 'prog.c')];
  const v: Verdict = {
    seed,
    csmith: [...o.csmith],
    status: 'agreed',
    reason: '',
    runs: {},
    ms: {},
    repro: `node --conditions=ctk-source --stack-size=4000 ${self} --seed ${seed}${o.csmith.length ? ` --csmith-opts '${o.csmith.join(' ')}'` : ''}`,
  };
  const done = (status: Verdict['status'], reason: string) => ((v.status = status), (v.reason = reason), v);
  const gen = await run('csmith', csmithArgs, 60000, dir); // in dir: csmith writes platform.info into its working directory
  if (gen.code !== 0) return done('discarded', `csmith failed: ${gen.stderr.split('\n')[0]}`);
  const inc = `-I${runtimeDir}`;
  // the reference: gcc -O0 and -O2 must agree, and -O0 with the sanitizers must run clean
  const builds: [string, string[]][] = [
    ['gcc-O0', ['-O0']],
    ['gcc-O2', ['-O2']],
    ['ubsan', ['-O0', '-fsanitize=undefined,address', '-fno-sanitize-recover=all']],
  ];
  const outs: Record<string, Run> = {};
  for (const [name, flags] of builds) {
    const exe = join(dir, name);
    const cc = await run('gcc', [...flags, '-w', inc, join(dir, 'prog.c'), '-o', exe], TIMEOUT.gcc);
    if (cc.code !== 0) return done('discarded', `${name} does not compile: ${cc.stderr.split('\n').find(l => /error/.test(l)) ?? cc.stderr.split('\n')[0]}`);
    const r = await run(exe, ['1'], name === 'ubsan' ? 4 * o.slow : o.slow);
    outs[name] = r;
    v.ms[name] = r.ms;
    v.runs[name] = r.timedOut ? 'timeout' : r.code === 0 ? 'ok' : `exit ${r.code ?? r.signal}`;
    if (r.timedOut) return done('discarded', `slow (${name} over ${name === 'ubsan' ? 4 * o.slow : o.slow} ms)`);
    if (name === 'ubsan' && (r.code !== 0 || /runtime error|AddressSanitizer/.test(r.stderr)))
      return done('discarded', `sanitizer: ${(r.stderr.match(/runtime error: [^\n]*|AddressSanitizer: [\w-]+/) ?? ['exit ' + r.code])[0].replace(/\/[^ :]*\//g, '')}`);
    if (r.code !== 0) return done('discarded', `${name} exits with ${r.code ?? r.signal}`);
  }
  const ref = outs['gcc-O0'].stdout;
  if (outs['gcc-O2'].stdout !== ref) return done('discarded', 'gcc -O0 and -O2 disagree');
  if (outs['ubsan'].stdout !== ref) return done('discarded', 'the sanitized build prints something else');
  writeFileSync(join(dir, 'expected.txt'), ref);
  for (const name of ['gcc-O0', 'gcc-O2', 'ubsan']) rmSync(join(dir, name), { force: true });

  // ctk-c
  const prep = await run(NODE[0], [...NODE.slice(1), self, '--prepare', dir], TIMEOUT.prepare);
  if (prep.timedOut) return done('crashed', `ctk-c: compile over ${TIMEOUT.prepare} ms`);
  if (!existsSync(join(dir, 'prepare.json'))) return done('crashed', `ctk-c: ${prep.stderr.split('\n').slice(0, 3).join(' | ')}`);
  const pj = JSON.parse(readFileSync(join(dir, 'prepare.json'), 'utf8')) as { ok: boolean; refused?: string; crashed?: string; native?: string; ms?: number };
  if (pj.ms) v.ms['ctk-compile'] = pj.ms;
  if (pj.crashed) return done('crashed', `ctk-c: ${pj.crashed.split('\n')[0]}`);
  if (pj.refused) return done('refused', pj.refused);
  const mid = join(dir, 'ctk.mid');
  // the native object, in a child with a timeout (a backend that takes too long skips the engine, and is noted)
  if (o.engines.includes('native')) {
    const r = await run(NODE[0], [...NODE.slice(1), self, '--native', mid], o.nativeTimeout);
    v.ms['ctk-native-compile'] = r.ms;
    if (r.timedOut) pj.native = `skipped: x86-64 backend over ${o.nativeTimeout} ms`;
    else if (r.code !== 0) pj.native = (r.stderr.split('\n').find(x => /x86-64 backend/.test(x)) ?? `x86-64 backend: ${r.stderr.split('\n')[0]}`).slice(0, 200);
  }
  const differ: string[] = [];
  const crash: string[] = [];
  const slow: string[] = [];
  const ub: string[] = [];
  const engines = [...o.engines, ...(o.rv32 ? ['rv32emu'] : [])];
  {
    for (const e of engines) {
      const name = `ctk-${e}`;
      let r: Run;
      if (e === 'native') {
        const ne = pj.native;
        if (ne) {
          if (!ne.startsWith('skipped')) crash.push(`${name}: ${ne}`);
          v.runs[name] = ne;
          continue;
        }
        r = await run(o.host, [join(dir, 'ctk.so'), 'prog', '1'], TIMEOUT.native);
      } else r = await run(NODE[0], [...NODE.slice(1), self, `--run-${e}`, mid, 'prog', '1'], e === 'interp' ? TIMEOUT.interp : TIMEOUT.rv32emu);
      v.ms[name] = r.ms;
      const ubLine = /UBError[^\n]*/.exec(r.stderr)?.[0];
      if (r.timedOut) {
        slow.push(name);
        v.runs[name] = 'timeout';
      } else if (ubLine) {
        // mid's interpreter found undefined behaviour in a program that has none: a fact the front end should not give
        writeFileSync(join(dir, `${name}.txt`), r.stdout + `\n--- stderr\n${r.stderr}`);
        ub.push(`${name}: ${ubLine.slice(0, 200)}`);
        v.runs[name] = ubLine.slice(0, 120);
      } else if (r.code === null) {
        crash.push(`${name}: signal ${r.signal}`);
        v.runs[name] = `signal ${r.signal}`;
      } else if (r.stdout === ref && r.code === 0) v.runs[name] = 'ok';
      else if (r.code !== 0 && r.code !== 134 && !r.stdout && /Error|error/.test(r.stderr)) {
        crash.push(`${name}: ${e === 'rv32emu' ? 'rv32 backend/emulator' : e === 'interp' ? 'interpreter' : 'native host'}: ${r.stderr.split('\n').find(x => /rror/.test(x))}`);
        v.runs[name] = `engine error`;
      } else {
        writeFileSync(join(dir, `${name}.txt`), r.stdout + (r.stderr ? `\n--- stderr\n${r.stderr}` : ''));
        const a = r.stdout.split('\n'),
          b = ref.split('\n');
        let k = 0;
        while (k < a.length && k < b.length && a[k] === b[k]) k++;
        v.runs[name] = `line ${k + 1}: ${JSON.stringify((a[k] ?? '<end>').slice(0, 80))}${r.code ? ` exit ${r.code}${/wasm trap: [^\n]*/.exec(r.stderr)?.[0] ? ` (${/wasm trap: [^\n]*/.exec(r.stderr)![0]})` : ''}` : ''}`;
        differ.push(name);
      }
    }
  }
  rmSync(join(dir, 'ctk.s'), { force: true });
  if (ub.length) return done('ub', ub.join('; '));
  if (differ.length) {
    // LP64 against ILP32? (see clangRef)
    const c = await clangRef(dir, o.work);
    v.runs['clang-wasm32'] = c === null ? 'failed' : c === ref ? 'as gcc' : 'other';
    if (c !== null && c !== ref) {
      const same = differ.filter(n => readFileSync(join(dir, `${n}.txt`), 'latin1').split('\n--- stderr\n')[0] === c);
      if (same.length === differ.length) return done('discarded', `ILP32: clang --target=wasm32 prints what ctk-c prints (${differ.join(' ')})`);
    }
    return done('differed', differ.join(' '));
  }
  if (crash.length) return done('crashed', crash.join('; '));
  if (slow.length) return done('timeout', slow.join(' '));
  return done('agreed', '');
}

// ------------------------------------------------------------------ the ILP32 arbiter
// gcc's reference is LP64 (x86-64), ctk-c is ILP32 (wasm32): Csmith's constants with an L or UL suffix have other types
// there (`x < 4294967295UL` compares in 64 bits on x86-64, in 32 on wasm32), so a program may print other checksums
// without a bug. For a program that differs, clang --target=wasm32 -O0 with ctk-c's own C library (as CTK-008's
// 14-libc-clang.ts builds it) decides: when it prints what ctk-c prints, the difference is the ABI's.
/** clang ($CLANG, else clang on the PATH; uu.local has clang-18) */
const CLANG = process.env['CLANG'] ?? 'clang';
const CLANG_FLAGS = ['--target=wasm32', '-mbulk-memory', '-nostdlib', '-nostdinc', '-isystem', join(LIBC_DIR, 'include'), '-isystem', INCLUDE_DIR, '-w'];

/**
 * the C library compiled by clang, once per work directory; the object files. Jobs run in parallel: each builds into a
 * directory of its own and renames it into place, and a job that loses the race uses the winner's.
 */
async function clangLibc(work: string): Promise<string[]> {
  const dir = join(work, 'clang-libc');
  const srcs = readdirSync(join(LIBC_DIR, 'src')).filter(f => f.endsWith('.c')).sort();
  const objs = (d: string) => srcs.map(f => join(d, f.replace(/\.c$/, '.o')));
  if (existsSync(dir)) return objs(dir);
  const tmp = `${dir}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  mkdirSync(tmp, { recursive: true });
  const o = objs(tmp);
  for (let i = 0; i < srcs.length; i++) {
    const r = await run(CLANG, [...CLANG_FLAGS, '-O1', '-fno-builtin', '-c', join(LIBC_DIR, 'src', srcs[i]), '-o', o[i]], 120000);
    if (r.code !== 0) throw new Error(`clang: libc/src/${srcs[i]}: ${r.stderr.split('\n')[0]}`);
  }
  try {
    renameSync(tmp, dir);
  } catch {
    rmSync(tmp, { recursive: true, force: true }); // another job was first
  }
  return objs(dir);
}

/** DIR/prog.c (or `file`) built by clang for wasm32 and run on the interpreter: its stdout, or null when that fails */
export async function clangRef(dir: string, work: string, file = join(dir, 'prog.c')): Promise<string | null> {
  const objs = await clangLibc(work);
  const obj = join(dir, 'clang.o'),
    wasm = join(dir, 'clang.wasm');
  const c = await run(CLANG, [...CLANG_FLAGS, '-O0', `-I${runtimeDir}`, '-c', file, '-o', obj], 120000);
  if (c.code !== 0) return null;
  const l = await run(findRustLld(), ['-flavor', 'wasm', '-z', 'stack-size=1048576', '-o', wasm, obj, ...objs], 120000);
  if (l.code !== 0) return null;
  const r = await run(NODE[0], [...NODE.slice(1), self, '--run-interp', wasm, 'prog', '1'], TIMEOUT.interp);
  return r.timedOut || r.code !== 0 ? null : r.stdout;
}

function writeRepro(dir: string, v: Verdict): void {
  writeFileSync(join(dir, 'result.json'), JSON.stringify(v, null, 1));
  writeFileSync(join(dir, 'repro.sh'), `#!/bin/sh\n# seed ${v.seed}: ${v.status} ${v.reason}\n${v.repro}\n`);
}

/** the short form of a refusal, for counting: positions, names and numbers dropped */
const refusalKey = (msg: string) =>
  msg
    .replace(/^[^:]*:\d+:\d+: /, '')
    .replace(/'[^']*'/g, "'…'")
    .replace(/\b\d+\b/g, 'N')
    .slice(0, 120);

// ------------------------------------------------------------------ batch
async function batch(): Promise<void> {
  const count = Number(opt('--count', '100'));
  const start = Number(opt('--start', '1'));
  const jobs = Math.min(4, Number(opt('--jobs', '4')));
  const work = resolve(opt('--work', join(repo, '..', '_fuzz', 'csmith')));
  const rv32Every = Number(opt('--rv32-every', '10'));
  const engines = opt('--engines', 'interp,native').split(',');
  const slow = Number(opt('--slow', '2000'));
  const nativeTimeout = Number(opt('--native-timeout', '60000'));
  const csmith = has('--csmith-opts') ? opt('--csmith-opts', '').split(/\s+/).filter(Boolean) : CSMITH_OPTS;
  const keep = has('--keep');
  ensureRuntime();
  const host = buildWasiHost(NATIVE_OUT);
  mkdirSync(work, { recursive: true });
  await waitForQuietMachine();
  const seeds = Array.from({ length: count }, (_, i) => start + i);
  const t0 = Date.now();
  console.error(`csmith batch: seeds ${start}..${start + count - 1}, ${jobs} jobs, engines ${engines.join(',')}, rv32emu every ${rv32Every}, work ${work}`);
  const verdicts = await pool(
    seeds,
    jobs,
    async seed => {
      const dir = join(work, `seed-${seed}`);
      rmSync(dir, { recursive: true, force: true });
      let v: Verdict;
      try {
        v = await check(seed, dir, { csmith, engines, rv32: rv32Every > 0 && seed % rv32Every === 0, slow, host, nativeTimeout, work });
      } catch (e) {
        v = { seed, csmith, status: 'crashed', reason: `harness: ${(e as Error).message}`, runs: {}, ms: {}, repro: '' };
      }
      if (v.status === 'differed' || v.status === 'ub' || v.status === 'crashed' || v.status === 'timeout' || keep) writeRepro(dir, v);
      else rmSync(dir, { recursive: true, force: true });
      writeFileSync(join(work, 'verdicts.jsonl'), JSON.stringify(v) + '\n', { flag: 'a' });
      if (v.status === 'differed' || v.status === 'ub' || v.status === 'crashed') console.error(`  seed ${seed}: ${v.status} ${v.reason}`);
      return v;
    },
    n => {
      if (n % 25 === 0 || n === seeds.length) console.error(`  ${n}/${seeds.length} (${Math.round((Date.now() - t0) / 1000)} s)`);
    },
  );
  const summary = summarize(verdicts, { start, count, csmith, engines, rv32Every, nativeTimeout, seconds: Math.round((Date.now() - t0) / 1000) });
  writeFileSync(join(work, `summary-${start}-${start + count - 1}.json`), JSON.stringify(summary, null, 1));
  printSummary(summary, work);
}

export function summarize(vs: Verdict[], meta: Record<string, unknown>) {
  const by = (st: Verdict['status']) => vs.filter(v => v.status === st);
  const count = (xs: string[]) => {
    const t: Record<string, number> = {};
    for (const x of xs) t[x] = (t[x] ?? 0) + 1;
    return Object.fromEntries(Object.entries(t).sort((a, b) => b[1] - a[1]));
  };
  return {
    ...meta,
    generated: vs.length,
    discarded: by('discarded').length,
    discardedWhy: count(by('discarded').map(v => v.reason.replace(/\(.*\)/, '').replace(/: .*/, '').trim())),
    agreed: by('agreed').length,
    differed: by('differed').map(v => ({ seed: v.seed, runs: v.reason })),
    ub: by('ub').map(v => ({ seed: v.seed, runs: v.reason })),
    crashed: by('crashed').map(v => ({ seed: v.seed, reason: v.reason.slice(0, 200) })),
    crashedWhere: count(by('crashed').flatMap(v => v.reason.split('; ').map(x => (/x86-64 backend/.test(x) ? 'x86-64 backend' : /rv32/.test(x) ? 'rv32 backend/emulator' : /interpreter/.test(x) ? 'interpreter' : /native host/.test(x) ? 'native host' : 'ctk-c')))),
    nativeSkipped: vs.filter(v => Object.values(v.runs).some(r => r.startsWith('skipped'))).map(v => v.seed),
    refused: by('refused').length,
    refusedWhy: count(by('refused').map(v => refusalKey(v.reason))),
    timedOut: by('timeout').map(v => ({ seed: v.seed, runs: v.reason })),
  };
}

function printSummary(s: ReturnType<typeof summarize>, work: string): void {
  console.log(`\ncsmith: ${s.generated} generated, ${s.discarded} discarded, ${s.agreed} agreed, ${s.differed.length} differed, ${s.ub.length} UBError, ${s.crashed.length} crashed, ${s.refused} refused, ${s.timedOut.length} timed out (${work})`);
  console.log(`  discarded: ${JSON.stringify(s.discardedWhy)}`);
  if (s.refused) console.log(`  refused: ${JSON.stringify(s.refusedWhy)}`);
  if (s.crashed.length) console.log(`  crashed in: ${JSON.stringify(s.crashedWhere)}`);
  if (s.nativeSkipped.length) console.log(`  native skipped (x86-64 backend over the timeout) for ${s.nativeSkipped.length}: ${s.nativeSkipped.join(' ')}`);
  for (const d of s.differed) console.log(`  differed: seed ${d.seed}: ${d.runs}`);
  for (const d of s.ub) console.log(`  UBError: seed ${d.seed}: ${d.runs}`);
  for (const d of s.crashed) console.log(`  crashed: seed ${d.seed}: ${d.reason}`);
  for (const d of s.timedOut) console.log(`  timed out: seed ${d.seed}: ${d.runs}`);
}

/** fetch Csmith's runtime headers (41-csmith-runtime.sh) if they are not there */
export function ensureRuntime(): void {
  if (existsSync(join(runtimeDir, 'csmith.h'))) return;
  execFileSync('sh', [join(here, '41-csmith-runtime.sh')], { stdio: 'inherit', env: { ...process.env, CTK_THIRD_PARTY: thirdParty } });
}

// ------------------------------------------------------------------ reproduce one seed
async function reproduce(seed: number): Promise<void> {
  const csmith = has('--csmith-opts') ? opt('--csmith-opts', '').split(/\s+/).filter(Boolean) : CSMITH_OPTS;
  const work = resolve(opt('--work', join(repo, '..', '_fuzz', 'csmith')));
  ensureRuntime();
  const host = buildWasiHost(NATIVE_OUT);
  const dir = join(work, `seed-${seed}`);
  rmSync(dir, { recursive: true, force: true });
  const v = await check(seed, dir, { csmith, engines: ['interp', 'native'], rv32: true, slow: Number(opt('--slow', '10000')), host, nativeTimeout: Number(opt('--native-timeout', '600000')), work });
  writeRepro(dir, v);
  console.log(`seed ${seed}: ${v.status}${v.reason ? `: ${v.reason}` : ''}`);
  for (const [k, r] of Object.entries(v.runs)) console.log(`  ${k.padEnd(18)} ${r}${v.ms[k] !== undefined ? `  (${v.ms[k]} ms)` : ''}`);
  console.log(`  files: ${dir}`);
}

// ------------------------------------------------------------------ one file (the interestingness test)
/**
 * --one FILE --engine E: FILE through ctk-c and one engine; the program's stdout, and its exit code (3: ctk-c refused or
 * crashed).
 */
async function one(file: string, engine: string): Promise<void> {
  const resolveInc = fileResolver([runtimeDir], { hosted: true });
  let prog: MidProgram;
  try {
    prog = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc: libcSources() }).program;
  } catch (e) {
    process.stderr.write(`${e instanceof CError ? 'refused' : 'crashed'}: ${String((e as Error).message).split('\n')[0]}\n`);
    process.exitCode = 3;
    return;
  }
  if (engine === 'native') {
    const host = buildWasiHost(NATIVE_OUT);
    const tmp = join(dirname(resolve(file)), `ctkc-one-${process.pid}`);
    mkdirSync(tmp, { recursive: true });
    try {
      compileNative(prog, join(tmp, 'p.so'), NATIVE_OUT);
      const r = await run(host, [join(tmp, 'p.so'), 'prog', '1'], TIMEOUT.native);
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      process.exitCode = r.code ?? 4;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    return;
  }
  const res = (engine === 'rv32emu' ? runRv32Emu : runWasi)(prog, { args: ['prog', '1'], write: (fd, b) => writeSync(fd, b) });
  process.exitCode = res.code;
}

// a few helpers other scripts use
export { run as runCommand };
export const execFileP = (cmd: string, args: string[]) =>
  new Promise<string | null>(res => execFile(cmd, args, (e, _o, stderr) => res(e ? String(stderr || e.message).trim() : null)));

// ------------------------------------------------------------------ the command line (last: the module's constants are initialized)
const isMain = resolve(process.argv[1] ?? '') === self;
if (!isMain) {
  // imported by another script: nothing to run
} else if (argv[0] === '--prepare') {
  prepare(argv[1]);
} else if (argv[0] === '--native') {
  native(argv[1]);
} else if (argv[0] === '--run-interp' || argv[0] === '--run-rv32emu') {
  const [file, ...args] = argv.slice(1);
  const res = (argv[0] === '--run-interp' ? runWasi : runRv32Emu)(loadProgram(file), { args, write: (fd, b) => writeSync(fd, b) });
  process.exitCode = res.code;
} else if (argv[0] === '--clang-ref') {
  // --clang-ref FILE: FILE built by clang --target=wasm32 with ctk-c's library, run on the interpreter (42-interesting.sh)
  const file = resolve(argv[1]);
  const out = await clangRef(dirname(file), resolve(opt('--work', join(repo, '..', '_fuzz', 'csmith'))), file);
  if (out === null) process.exitCode = 1;
  else process.stdout.write(out);
} else if (argv[0] === '--one') {
  await one(argv[1], opt('--engine', 'interp'));
} else if (has('--seed')) {
  await reproduce(Number(opt('--seed', '0')));
} else {
  await batch();
}

