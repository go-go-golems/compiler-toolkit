// programs.ts — the program workloads: every program of apps/c/realworld whose manifest has a `workload` (CoreMark,
// Embench, zlib's zbench …), built four ways and run as whole processes, the sample being one run's wall time:
//
//   gcc    gcc -O2, native, with the machine's C library
//   clang  clang -O2, native
//   ours   clang --target=wasm32-wasip1 -O2 with wasi-libc built by clang (the harness's reference build), on apps/wasm's backend
//   ctkc   ctk-c (C to mid) on apps/wasm's backend, with no Wasm binary in between
//
// The two wasm builds run under apps/wasm's native WASI host. Every run is in a fresh directory filled from the workload's
// files and is judged by the workload's check (a failed check fails the cell). Native builds are of the ladder's pinned
// releases only (the user: "you can build and run it, it's vetted source"), in $CTK_THIRD_PARTY/native/<project>/
// <program>/, never in the repository. This was apps/c/realworld/time.ts (CTK-011).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildCtkc, buildRef, buildRefLibc, flags, haveReference } from '../../apps/c/realworld/build.ts';
import { fetchProject } from '../../apps/c/realworld/fetch.ts';
import { expandSources, loadProject, pathOf, programs, projectNames, thirdParty } from '../../apps/c/realworld/manifest.ts';
import type { Project, ProgramSpec, RunSpec, Workload } from '../../apps/c/realworld/manifest.ts';
import { exec, judge, nativeModule, prepare, referenceModule } from '../../apps/c/realworld/run.ts';
import { buildWasiHost, hostFlags, NATIVE_OUT } from '@go-go-golems/ctk-wasm/run/native';

export const PROGRAM_BUILDS = ['gcc', 'clang', 'ours', 'ctkc'] as const;

/** a workload ready to run: how to start one run of each build that built, and why the others did not */
export interface Program {
  /** `<project>/<program>` */
  workload: string;
  p: Project;
  prog: ProgramSpec;
  w: Workload;
  /** build → the command of one run in its fresh directory `root` */
  launch: Map<string, (root: string) => [string, string[]]>;
  /** build → why it did not build */
  errors: Map<string, string>;
}

const cc = (b: string) => (b === 'gcc' ? process.env['GCC'] || 'gcc' : process.env['CLANG'] || 'clang');

function have(cmd: string): boolean {
  try {
    execFileSync(cmd, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** gcc or clang -O2 of the program, natively; the error's first lines when it fails */
function buildNative(compiler: string, p: Project, prog: ProgramSpec, out: string): string | null {
  // (the native baselines keep the flags they were timed with; the manifests' flags, -fwrapv and -fwrapv-pointer, are for the two wasm32 builds)
  const { include, defines } = flags(p, prog);
  try {
    execFileSync(compiler, ['-O2', '-w', '-o', out, ...include.flatMap(i => ['-I', i]), ...Object.entries(defines).map(([k, v]) => `-D${k}=${v}`), ...expandSources(p, prog.sources), '-lm'], {
      stdio: 'pipe',
      maxBuffer: 1 << 24,
    });
    return null;
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? (e as Error).message).trim().split('\n').slice(0, 3).join(' ');
  }
}

/** the projects' workload names, `<project>/<program>` (no download) */
export function listPrograms(): string[] {
  return projectNames().flatMap(n => {
    const p = loadProject(n);
    return programs(p.m).filter(prog => prog.workload).map(prog => `${n}/${prog.name}`);
  });
}

/** fetch the projects, build every workload's builds; `only` selects workloads by `<project>/<program>` or project.
 * `reuse`: a build whose output is there already is taken as it is (`run --no-build`: a timed run's measure, after its
 * build, CTK-043) */
export async function buildPrograms(work: string, builds: readonly string[], only: readonly string[], log: (s: string) => void, offline = false, reuse = false): Promise<Program[]> {
  work = resolve(work); // each run's working directory is its own root
  const tp = thirdParty();
  const usable = builds.filter(b => {
    const ok = b === 'gcc' || b === 'clang' ? have(cc(b)) : b === 'ours' ? haveReference() : b === 'ctkc';
    if (!ok) log(`programs: no ${b} build (its compiler is not there)`);
    return ok;
  });
  const host = buildWasiHost(NATIVE_OUT);
  const libc = usable.includes('ours') ? await buildRefLibc() : null;
  const out: Program[] = [];
  for (const name of projectNames()) {
    const p = loadProject(name, { thirdParty: tp });
    const progs = programs(p.m).filter(prog => prog.workload && (!only.length || only.includes(name) || only.includes(`${name}/${prog.name}`)));
    if (!progs.length) continue;
    for (const l of fetchProject(p, { thirdParty: tp, offline }).log) log(`${name}: ${l}`);
    // files the build needs, made from the sources (apps/c/realworld/manifest.ts: generate; MicroPython's genhdr)
    if (p.m.generate) {
      const mod = (await import(pathOf(p, p.m.generate))) as { generate: (p: Project) => string[] };
      for (const l of mod.generate(p)) log(`${name}: ${l}`);
    }
    for (const prog0 of progs) {
      const w = prog0.workload!;
      const prog: ProgramSpec = { ...prog0, defines: { ...(prog0.defines ?? {}), ...(w.defines ?? {}) } };
      const dir = join(work, 'programs', name, prog.name);
      const ndir = join(tp, 'native', name, prog.name);
      mkdirSync(dir, { recursive: true });
      mkdirSync(ndir, { recursive: true });
      const P: Program = { workload: `${name}/${prog.name}`, p, prog, w, launch: new Map(), errors: new Map() };
      for (const b of usable) {
        if (b === 'gcc' || b === 'clang') {
          const bin = join(ndir, b);
          const err = reuse && existsSync(bin) ? null : buildNative(cc(b), p, prog, bin);
          if (err) P.errors.set(b, `build: ${err}`);
          else P.launch.set(b, () => [bin, [...(w.args ?? [])]]);
        } else {
          const file = join(dir, `${b}.${b === 'ctkc' ? 'mid' : 'wasm'}`);
          const so = join(dir, `${b}.so`);
          let err: string | null = null;
          if (!reuse || !existsSync(so)) {
            const r = b === 'ctkc' ? buildCtkc(p, prog, file) : await buildRef(p, prog, file, join(dir, 'ref-obj'), libc!); // 'ours' is usable only with the reference
            err = !r.ok ? `build: ${String(r.error).split('\n')[0]}` : b === 'ctkc' ? nativeModule(file, so) : referenceModule(p, prog, file, so);
          }
          if (err) P.errors.set(b, err);
          else P.launch.set(b, root => [host, [...hostFlags({ dir: root, env: w.env }, '--'), so, prog.name, ...(w.args ?? [])]]);
        }
        log(`build: ${P.workload} ${b}: ${P.errors.get(b) ?? 'ok'}`);
      }
      out.push(P);
    }
  }
  return out;
}

/** one run of a program's build in a fresh directory: its wall time (ns) or why it failed its check */
export async function runProgram(work: string, P: Program, build: string): Promise<{ ns: number } | { error: string }> {
  const launch = P.launch.get(build);
  if (!launch) return { error: P.errors.get(build) ?? 'not built' };
  const run: RunSpec = { ...P.w, name: 'time' };
  const rdir = join(resolve(work), 'programs', P.p.m.name, P.prog.name, build);
  const root = prepare({ p: P.p, program: P.prog.name, run, engine: 'native', module: '', dir: rdir });
  const [cmd, args] = launch(root);
  const input = P.w.stdin ? readFileSync(pathOf(P.p, P.w.stdin)) : null;
  const raw = await exec(cmd, args, P.w.timeout?.native ?? 600000, input, { cwd: root });
  writeFileSync(join(rdir, 'stdout'), raw.stdout);
  const v = judge(run, raw, rdir, null, true);
  if (v.status !== 'pass') return { error: `${v.class}: ${v.detail}` };
  return { ns: Math.round(raw.ms * 1e6) };
}
