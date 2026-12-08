// 03-native-oracle.ts — CTK-023's native oracle: every run of the given projects (default zstd, xz, chibicc) built by
// gcc -O2 and clang -O2 natively (x86-64 Linux, glibc, LP64: the manifest's sources, -I and -D, the extraction with its
// patches as the harness made it; the manifest's function-like defines, stubs for what WASI lacks, left out), run in a
// fresh directory filled as the harness fills it (its files, its environment, TZ=UTC), and compared with ctk-c's run
// of the same run on the native engine
// (<work>/<project>/<program>/<run>/native, written by `realworld.ts run`): the exit code, stdout, and the run's
// `outputs` byte for byte. For zstd and xz that is "the reference build's compressed bytes"; for chibicc it is "chibicc
// built by ctk-c and by gcc emit the same assembler text". stderr is not compared (the zstd tests print the word size
// and context sizes there). A vetted, pinned release built natively, in $CTK_THIRD_PARTY/native/ (CTK-011's rule).
//
//   node --conditions=ctk-source --stack-size=4000 03-native-oracle.ts [--work DIR] [--cc gcc,clang] [--programs a,b] [project…]
//
// Writes ../various/native-oracle.tsv (one line per run and compiler) and prints a summary; exits 1 when a run differs.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { flags } from '../../../../../../apps/c/realworld/build.ts';
import { expandSources, loadProject, pathOf, programs, thirdParty } from '../../../../../../apps/c/realworld/manifest.ts';
import type { ProgramSpec, Project, RunSpec } from '../../../../../../apps/c/realworld/manifest.ts';
import { exec, pool, prepare } from '../../../../../../apps/c/realworld/run.ts';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const valued = new Set(['--work', '--cc', '--programs']);
const names = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const projects = names.length ? names : ['zstd', 'xz', 'chibicc'];
const work = resolve(opt('--work') ?? join(here, '../../../../../../apps/c/out/realworld'));
const compilers = (opt('--cc') ?? 'gcc,clang').split(',');
const only = opt('--programs')?.split(',');

/** the native build of a program: gcc or clang -O2 of its sources with its -I and -D (as tools/bench's programs.ts) */
async function build(cc: string, p: Project, prog: ProgramSpec, out: string): Promise<string | null> {
  const { include, defines: all } = flags(p, prog);
  // a function-like define is a stub for what WASI lacks (zstd's chown and fchown): glibc declares the real one, and
  // the macro would break its declaration
  const defines = Object.fromEntries(Object.entries(all).filter(([k]) => !k.includes('(')));
  try {
    await run(cc, ['-O2', '-w', '-o', out, ...include.flatMap(i => ['-I', i]), ...Object.entries(defines).map(([k, v]) => `-D${k}=${v}`), ...expandSources(p, prog.sources), '-lm'], { maxBuffer: 1 << 26 });
    return null;
  } catch (e) {
    return String((e as { stderr?: string }).stderr ?? e).split('\n').slice(0, 3).join(' ');
  }
}

interface Row {
  project: string;
  program: string;
  run: string;
  cc: string;
  verdict: 'same' | 'differs' | 'no ctk-c run' | 'build failed';
  detail: string;
}

const rows: Row[] = [];
for (const name of projects) {
  const p = loadProject(name);
  if (!existsSync(p.src)) throw new Error(`${p.src}: not extracted (realworld.ts fetch ${name})`);
  const progs = programs(p.m).filter(x => !only || only.includes(x.name));
  const jobs: { prog: ProgramSpec; cc: string; bin: string }[] = [];
  for (const prog of progs)
    for (const cc of compilers) {
      const dir = join(thirdParty(), 'native', 'ctk023', name, prog.name);
      mkdirSync(dir, { recursive: true });
      jobs.push({ prog, cc, bin: join(dir, cc) });
    }
  const built = await pool(jobs, 4, async j => ({ ...j, err: await build(j.cc, p, j.prog, j.bin) }));
  for (const b of built) {
    process.stderr.write(`${name}/${b.prog.name} ${b.cc}: ${b.err ?? 'built'}\n`);
    const tasks = b.prog.runs.map((r: RunSpec) => ({ r }));
    const results = await pool(tasks, 4, async ({ r }) => {
      const row: Row = { project: name, program: b.prog.name, run: r.name, cc: b.cc, verdict: 'same', detail: '' };
      if (b.err) return { ...row, verdict: 'build failed' as const, detail: b.err };
      const ours = join(work, name, b.prog.name, r.name, 'native');
      if (!existsSync(join(ours, 'status.json'))) return { ...row, verdict: 'no ctk-c run' as const, detail: ours };
      const dir = join(thirdParty(), 'native', 'ctk023', name, b.prog.name, `run-${b.cc}`, r.name);
      const root = prepare({ p, program: b.prog.name, run: r, engine: 'native', module: '', dir });
      const env: Record<string, string> = { TZ: 'UTC' };
      for (const e of r.env ?? []) env[e.slice(0, e.indexOf('='))] = e.slice(e.indexOf('=') + 1);
      const stdin = r.stdin ? readFileSync(pathOf(p, r.stdin)) : null;
      const raw = await exec(b.bin, r.args ?? [], 600000, stdin, { env, cwd: root });
      writeFileSync(join(dir, 'stdout'), raw.stdout);
      writeFileSync(join(dir, 'stderr'), raw.stderr);
      const status = JSON.parse(readFileSync(join(ours, 'status.json'), 'utf8')) as { code: number };
      const diffs: string[] = [];
      if (raw.code !== status.code) diffs.push(`exit ${raw.code}, ctk-c's ${status.code}`);
      if (!raw.stdout.equals(readFileSync(join(ours, 'stdout')))) diffs.push('stdout');
      for (const o of r.check.outputs ?? []) {
        const x = join(root, o),
          y = join(ours, 'root', o);
        if (!existsSync(x) || !existsSync(y)) {
          if (existsSync(x) !== existsSync(y)) diffs.push(`${o} ${existsSync(x) ? 'only natively' : 'only by ctk-c'}`);
        } else if (!readFileSync(x).equals(readFileSync(y))) diffs.push(o);
      }
      return diffs.length ? { ...row, verdict: 'differs' as const, detail: diffs.join('; ') } : row;
    });
    rows.push(...results);
  }
}

const tsv = ['project\tprogram\trun\tcc\tverdict\tdetail', ...rows.map(r => [r.project, r.program, r.run, r.cc, r.verdict, r.detail].join('\t'))].join('\n') + '\n';
mkdirSync(join(here, '..', 'various'), { recursive: true });
const out = join(here, '..', 'various', `native-oracle${names.length ? '-' + names.join('-') : ''}.tsv`);
writeFileSync(out, tsv);
for (const name of projects)
  for (const cc of compilers) {
    const mine = rows.filter(r => r.project === name && r.cc === cc);
    const count = (v: Row['verdict']) => mine.filter(r => r.verdict === v).length;
    console.log(`${name} ${cc}: ${count('same')}/${mine.length} the same as ctk-c's${count('differs') ? `, ${count('differs')} differ` : ''}${count('no ctk-c run') ? `, ${count('no ctk-c run')} without a ctk-c run` : ''}${count('build failed') ? `, ${count('build failed')} not built` : ''}`);
  }
for (const r of rows.filter(r => r.verdict !== 'same')) console.log(`  ${r.project}/${r.program}/${r.run} ${r.cc}: ${r.verdict} ${r.detail}`);
console.log(`written: ${out}`);
process.exitCode = rows.some(r => r.verdict !== 'same') ? 1 : 0;
