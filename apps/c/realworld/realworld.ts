// realworld.ts — ctk-c on real C projects (CTK-011): the harness's command line and its campaign.
//
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts COMMAND [options] [project…]
//
//   fetch    download each project's archives into $CTK_THIRD_PARTY (default: _third_party beside the repository),
//            check their sha256 against the manifest, extract them (fetch.ts)
//   build    fetch, then build every program with ctk-c and the reference build (build.ts)
//   run      build, then run every program's runs on the engines and judge them (run.ts); writes results.json
//   report   the Markdown report of results.json (report.ts), to report.md and stdout
//   all      run, then report
//
// A program's `workload` (its timed run) is timed by tools/bench (bench.ts run --workloads programs), not here.
//
//   --engines interp,native,rv32emu,v8   the engines (default: native only; v8 runs ctk-c's program emitted as Wasm on
//                      node's WebAssembly)
//   --jobs N           child processes at a time: the runs, and the reference build's compiles (default 4, at most 4)
//   --work DIR         builds, run directories, results.json and report.md (default apps/c/out/realworld)
//   --no-reference     no reference build (no clang or rust-lld needed; checks that need it are skipped)
//   --offline          fail instead of downloading
//   --roundtrip        run ctk-c's programs emitted as Wasm (mid → Wasm, ctk-backend's structurizer): ctkc.rt.wasm
//                      beside ctkc.mid, on every engine (the reference stays clang's module)
//   --programs a,b     only these programs
//   --manifests DIR    the projects' directory (default apps/c/realworld; the tests use their own)
//   --third-party DIR  instead of $CTK_THIRD_PARTY
//   --json FILE        run, all: also write one record per project and engine for tools/gate (ctk-records/1)
//
// Projects are apps/c/realworld/<name>/manifest.json (manifest.ts), in the order of the ladder. Downloaded code is
// untrusted: it is read and compiled, never run natively, never built by its own scripts; its modules run only in
// our engines, each run in a fresh directory it cannot leave; the reference build (clang's module) runs natively.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEFAULT_ENGINES, ENGINES, loadProject, pathOf, programs as expand, projectNames, REALWORLD, REPO, thirdParty } from './manifest.ts';
import type { Engine, Project } from './manifest.ts';
import { fetchProject } from './fetch.ts';
import { buildCtkc, buildRef, buildRefLibc, haveReference } from './build.ts';
import { judge, nativeModule, pool, runTask } from './run.ts';
import type { Raw, Task } from './run.ts';
import { records, report } from './report.ts';
import { wasmBinary } from '../src/index.ts';
import { readProgram } from '../src/run/midfile.ts';
import type { ProgramResult, ProjectResult, Results } from './report.ts';

export interface CampaignOptions {
  projects?: string[];
  programs?: string[];
  engines?: Engine[];
  jobs?: number;
  work?: string;
  reference?: boolean;
  offline?: boolean;
  /** run ctk-c's programs emitted as Wasm (mid → Wasm) */
  roundtrip?: boolean;
  manifests?: string;
  thirdParty?: string;
  /** stop after fetching, or after building */
  until?: 'fetch' | 'build' | 'run';
  log?: (s: string) => void;
}

export const DEFAULT_WORK = join(REALWORLD, '..', 'out', 'realworld');

function commit(): string {
  if (process.env['CTK_COMMIT']) return process.env['CTK_COMMIT']; // a synced copy without .git (uu)
  try {
    return execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/** fetch, build, run and judge; the results (also written to <work>/results.json when it ran) */
export async function campaign(o: CampaignOptions = {}): Promise<Results> {
  const log = o.log ?? ((s: string) => process.stderr.write(s + '\n'));
  const work = resolve(o.work ?? DEFAULT_WORK);
  const engines = o.engines ?? [...DEFAULT_ENGINES];
  const jobs = Math.max(1, Math.min(4, o.jobs ?? 4));
  const tp = o.thirdParty ?? thirdParty();
  const names = o.projects?.length ? o.projects : projectNames(o.manifests);
  const reference = (o.reference ?? true) && haveReference();
  if ((o.reference ?? true) && !reference) log('no clang or rust-lld: the reference build is left out');
  mkdirSync(work, { recursive: true });
  const results: Results = { date: new Date().toISOString().slice(0, 10), commit: commit(), engines, reference, thirdParty: tp, projects: [] };

  // fetch
  const projects: { p: Project; r: ProjectResult }[] = [];
  for (const name of names) {
    const p = loadProject(name, { dir: o.manifests, thirdParty: tp, work });
    const r: ProjectResult = { manifest: p.m, programs: [] };
    results.projects.push(r);
    try {
      for (const l of fetchProject(p, { thirdParty: tp, offline: o.offline }).log) log(`${name}: ${l}`);
      // files the build needs, made from the sources (manifest.ts: generate)
      if (p.m.generate) {
        const mod = (await import(pathOf(p, p.m.generate))) as { generate: (p: Project) => string[] };
        for (const l of mod.generate(p)) log(`${name}: ${l}`);
      }
      projects.push({ p, r });
    } catch (e) {
      r.fetchError = (e as Error).message.split('\n')[0];
      log(`${name}: ${r.fetchError}`);
    }
  }
  if (o.until === 'fetch') return results;

  // build
  const libc = reference ? await buildRefLibc() : null;
  const built: { p: Project; prog: ReturnType<typeof expand>[number]; res: ProgramResult; dir: string }[] = [];
  for (const { p, r } of projects)
    for (const prog of expand(p.m)) {
      if (o.programs?.length && !o.programs.includes(prog.name)) continue;
      const dir = join(work, p.m.name, prog.name);
      mkdirSync(dir, { recursive: true });
      const ctkc = buildCtkc(p, prog, join(dir, 'ctkc.mid'));
      log(`${p.m.name}/${prog.name}: ctk-c ${ctkc.ok ? `${ctkc.bytes} bytes, ${ctkc.lines} lines, ${Math.round(ctkc.ms)} ms` : `${ctkc.class}: ${ctkc.error}`}`);
      if (ctkc.ok && o.roundtrip) {
        const t0 = performance.now();
        const rt = wasmBinary(readProgram(ctkc.wasm!));
        ctkc.wasm = join(dir, 'ctkc.rt.wasm');
        writeFileSync(ctkc.wasm, rt);
        log(`${p.m.name}/${prog.name}: emitted as Wasm ${rt.length} bytes, ${Math.round(performance.now() - t0)} ms`);
      }
      const ref = libc ? await buildRef(p, prog, join(dir, 'ref.wasm'), join(dir, 'ref-obj'), libc, jobs) : null;
      if (ref) log(`${p.m.name}/${prog.name}: reference ${ref.ok ? `${ref.bytes} bytes` : `${ref.class}: ${ref.error}`}`);
      const res: ProgramResult = { program: prog.name, ctkc, ref, runs: [] };
      r.programs.push(res);
      built.push({ p, prog, res, dir });
    }
  if (o.until === 'build') return results;

  // run
  const tasks: (Task & { res: ProgramResult; runIndex: number })[] = [];
  for (const b of built) {
    let so: string | null = null;
    if (b.res.ctkc.ok && engines.includes('native')) {
      so = join(b.dir, 'ctkc.so');
      const err = nativeModule(b.res.ctkc.wasm!, so);
      if (err) {
        b.res.nativeError = err;
        so = null;
      }
    }
    // v8 runs the program as Wasm: emitted once (with --roundtrip it is already)
    let v8: string | null = null;
    if (b.res.ctkc.ok && engines.includes('v8')) {
      if (b.res.ctkc.wasm!.endsWith('.wasm')) v8 = b.res.ctkc.wasm!;
      else {
        v8 = join(b.dir, 'ctkc.v8.wasm');
        writeFileSync(v8, wasmBinary(readProgram(b.res.ctkc.wasm!)));
      }
    }
    // the reference runs natively too: clang's module through the same x86-64 backend and WASI host
    let refSo: string | null = null;
    if (b.res.ref?.ok) {
      refSo = join(b.dir, 'ref.so');
      const err = nativeModule(b.res.ref.wasm!, refSo);
      if (err) {
        b.res.ref = { ...b.res.ref, ok: false, error: `the native engine on the reference: ${err}`, class: 'reference build failed' };
        refSo = null;
      }
    }
    // an expected stdout kept in a file (manifest.ts: stdoutFile), read once
    for (const run of b.prog.runs) if (run.check.stdoutFile) run.check.stdoutEquals = readFileSync(pathOf(b.p, run.check.stdoutFile), 'latin1');
    b.prog.runs.forEach((run, runIndex) => {
      b.res.runs.push({ name: run.name, verdicts: {} });
      const want = engines.filter(e => !run.engines || run.engines.includes(e));
      const base = { p: b.p, program: b.prog.name, run, res: b.res, runIndex };
      if (refSo) tasks.push({ ...base, engine: 'ref', module: refSo, dir: join(b.dir, run.name, 'ref') });
      if (!b.res.ctkc.ok) return;
      for (const e of want) {
        if (e === 'native' && !so) continue;
        tasks.push({ ...base, engine: e, module: e === 'native' ? so! : e === 'v8' ? v8! : b.res.ctkc.wasm!, dir: join(b.dir, run.name, e) });
      }
    });
  }
  log(`running ${tasks.length} runs, ${jobs} at a time`);
  let done = 0;
  const raws = await pool(tasks, jobs, async t => {
    const r = await runTask(t);
    done++;
    if (done % 20 === 0 || done === tasks.length) log(`  ${done}/${tasks.length}`);
    return r;
  });
  const byKey = new Map<string, { raw: Raw; dir: string }>();
  tasks.forEach((t, i) => byKey.set(`${t.p.m.name}/${t.program}/${t.runIndex}/${t.engine}`, { raw: raws[i], dir: t.dir }));
  tasks.forEach((t, i) => {
    const ref = byKey.get(`${t.p.m.name}/${t.program}/${t.runIndex}/ref`) ?? null;
    const v = judge(t.run, raws[i], t.dir, ref, t.engine === 'ref');
    t.res.runs[t.runIndex].verdicts[t.engine] = { ...v, ms: Math.round(raws[i].ms), code: raws[i].code };
  });
  writeFileSync(join(work, 'results.json'), JSON.stringify(results, null, 1));
  return results;
}

// ------------------------------------------------------------------ the command line
async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const valued = new Set(['--engines', '--jobs', '--work', '--programs', '--manifests', '--third-party', '--json']);
  const opt = (f: string) => (rest.includes(f) ? rest[rest.indexOf(f) + 1] : undefined);
  const names = rest.filter((a, i) => !a.startsWith('--') && !valued.has(rest[i - 1]));
  const o: CampaignOptions = {
    projects: names,
    programs: opt('--programs')?.split(','),
    engines: opt('--engines')?.split(',') as Engine[] | undefined,
    jobs: opt('--jobs') ? Number(opt('--jobs')) : undefined,
    work: opt('--work'),
    reference: !rest.includes('--no-reference'),
    offline: rest.includes('--offline'),
    roundtrip: rest.includes('--roundtrip'),
    manifests: opt('--manifests'),
    thirdParty: opt('--third-party'),
  };
  for (const e of o.engines ?? []) if (!(ENGINES as readonly string[]).includes(e)) throw new Error(`unknown engine ${e} (${ENGINES.join(', ')})`);
  const work = o.work ?? DEFAULT_WORK;
  const json = opt('--json');
  const writeRecords = (res: Results) => {
    if (json) writeFileSync(json, JSON.stringify(records(res), null, 1));
  };
  const writeReport = (res: Results) => {
    const md = report(res);
    writeFileSync(join(work, 'report.md'), md);
    process.stdout.write(md);
    process.stderr.write(`report: ${join(work, 'report.md')}\n`);
  };
  switch (cmd) {
    case 'fetch':
    case 'build':
    case 'run': {
      const res = await campaign({ ...o, until: cmd });
      if (cmd === 'run') writeRecords(res);
      return res.projects.some(p => p.fetchError) ? 1 : 0;
    }
    case 'all': {
      const res = await campaign(o);
      writeRecords(res);
      writeReport(res);
      return 0;
    }
    case 'report': {
      const file = join(work, 'results.json');
      if (!existsSync(file)) throw new Error(`${file}: no results (run first)`);
      writeReport(JSON.parse(readFileSync(file, 'utf8')) as Results);
      return 0;
    }
    default:
      process.stderr.write(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n') + '\n');
      return cmd ? 2 : 0;
  }
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) process.exitCode = await main(process.argv.slice(2));
