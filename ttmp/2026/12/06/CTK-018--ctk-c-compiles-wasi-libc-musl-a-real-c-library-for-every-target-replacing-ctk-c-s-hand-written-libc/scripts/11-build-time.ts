// 11-build-time.ts — how long ctk-c takes to build a hosted program, and how big the program is, with whatever C
// library the tree it runs in has: the old hand-written one (before CTK-018: its sources compiled with every program,
// cached in the process) or wasi-libc (the archive's index on disk, the members' front ends cached in the process).
// Run from the repository root of either tree; under tools/uu/timed.sh on uu for numbers that count (scripts/12).
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--out FILE.json]
//
// Each measurement is a child process of its own (a fresh process: nothing cached in memory):
//   hello        a printf of an int, a double and a string: the first compileProgram of the process, then the same
//                program again in that process (the library's analysed units cached), and the Wasm binary's size
//   hello-cold   (wasi-libc only) the same with an empty $CTK_THIRD_PARTY, so the first compile also builds the
//                archive's index and lays out the headers
//   sqlite       the real-world harness's build of SQLite's speedtest1 and sqltest with ctk-c (no reference build):
//                its own "ctk-c N bytes, L lines, MS ms" lines
// The source of each program is the same in both trees.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(process.cwd());
const NODE = [process.execPath, '--conditions=ctk-source', '--stack-size=4000'];
const self = process.argv[1];
const HELLO = '#include <stdio.h>\nint main(int argc, char **argv) { printf("hello, world %d %.3f %s\\n", argc + 41, 3.14159, argv[0]); return 0; }\n';

async function child(): Promise<void> {
  const imp = (p: string) => import(pathToFileURL(join(repo, p)).href);
  const index = await imp('apps/c/src/index.ts');
  let opts: () => Record<string, unknown>;
  let library: string;
  if (existsSync(join(repo, 'apps/c/libc/library.ts'))) {
    const lib = await imp('apps/c/libc/library.ts');
    opts = () => lib.hosted([]);
    library = 'wasi-libc';
  } else {
    const r = await imp('apps/c/src/resolve.ts');
    opts = () => ({ resolve: r.fileResolver([], { hosted: true }), libc: r.libcSources() });
    library = 'ctk-c (hand-written)';
  }
  const src = [{ path: '/hello.c', text: HELLO }];
  const t0 = performance.now();
  const p1 = index.compileProgram(src, opts()).program;
  const t1 = performance.now();
  index.compileProgram(src, opts());
  const t2 = performance.now();
  const bytes = index.wasmBinary(p1).length;
  process.stdout.write(JSON.stringify({ library, firstMs: Math.round(t1 - t0), againMs: Math.round(t2 - t1), wasmBytes: bytes, functions: p1.ir.fns.length }) + '\n');
}

function measure(env: Record<string, string> = {}): Record<string, unknown> {
  const t = performance.now();
  const r = spawnSync(NODE[0], [...NODE.slice(1), self, '--child'], { cwd: repo, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 24 });
  if (r.status !== 0) throw new Error(`child: exit ${r.status}: ${r.stderr}`);
  return { ...JSON.parse(r.stdout.trim().split('\n').pop()!), processMs: Math.round(performance.now() - t) };
}

async function main(): Promise<void> {
  let tree = process.env['CTK_COMMIT'] ?? '';
  if (!tree)
    try {
      tree = execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      tree = 'unknown (no git; set CTK_COMMIT)';
    }
  const out: Record<string, unknown> = { tree };
  measure(); // the library's on-disk caches are made, if any
  out['hello'] = [measure(), measure(), measure()];
  if (existsSync(join(repo, 'apps/c/libc/library.ts'))) {
    // an empty third-party directory: the index is built again (the extraction itself is named by its own variable)
    const tp = process.env['CTK_THIRD_PARTY'] ?? resolve(repo, '..', '_third_party');
    const cold = mkdtempSync(join(tmpdir(), 'ctk-build-time-'));
    try {
      out['helloCold'] = measure({ CTK_THIRD_PARTY: cold, CTK_WASI_LIBC_DIR: join(tp, 'wasi-libc-wasi-sdk-34') });
    } finally {
      rmSync(cold, { recursive: true, force: true });
    }
  }
  const work = mkdtempSync(join(tmpdir(), 'ctk-build-time-rw-'));
  try {
    const r = spawnSync(NODE[0], [...NODE.slice(1), 'realworld/realworld.ts', 'build', 'sqlite', '--no-reference', '--offline', '--jobs', '1', '--work', work], {
      cwd: join(repo, 'apps/c'),
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
    out['sqlite'] = (r.stdout + r.stderr).split('\n').filter(l => /: ctk-c /.test(l));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const json = JSON.stringify(out, null, 1);
  const i = process.argv.indexOf('--out');
  if (i > 0) writeFileSync(process.argv[i + 1], json + '\n');
  process.stdout.write(json + '\n');
}

if (process.argv.includes('--child')) await child();
else await main();
