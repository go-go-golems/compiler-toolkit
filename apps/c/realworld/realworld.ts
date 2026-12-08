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
//   --list-items       print the items (below) of the projects, engines and programs asked for, and run nothing
//
// For tools/gate (and gated), the job contract of apps/wasm's items.ts (run, all): an item is one run of a program on
// one engine, `ref` (the reference build) included: `<project>/<engine>/<program>/<run>`, keyed `<project>/<engine>`
// (`zlib/native/example/run`). GATED_ITEMS runs only those, building each program once for every engine that wants it
// (and the reference too when a wanted run is compared with it); GATED_RESULTS gets a line per run as it is judged, and
// for a build that failed a failure per run it had. A run's line is as the campaign's tally counts it (report.ts).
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
import { buildCtkc, buildRef, buildRefLibc, flags, haveReference, sharedOptions } from './build.ts';
import { judge, nativeModule, pool, runTask } from './run.ts';
import type { Raw, Task } from './run.ts';
import { report } from './report.ts';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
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
  /** the items to run, and where their lines go (run and all: the job contract, apps/wasm's items.ts); default: every
   * item, no lines */
  items?: Items;
}

/** a run's item: `<project>/<engine>/<program>/<run>` */
export const itemName = (project: string, engine: Engine | 'ref', program: string, run: string): string => `${project}/${engine}/${program}/${run}`;

/** the items of a campaign (--list-items): every run of every program asked for, on each engine it runs on, and on the
 * reference build unless it is left out */
export function campaignItems(o: CampaignOptions = {}): string[] {
  const engines = o.engines ?? [...DEFAULT_ENGINES];
  const names = o.projects?.length ? o.projects : projectNames(o.manifests);
  const out: string[] = [];
  for (const name of names) {
    const p = loadProject(name, { dir: o.manifests, thirdParty: o.thirdParty ?? thirdParty(), work: o.work ?? DEFAULT_WORK });
    for (const prog of expand(p.m)) {
      if (o.programs?.length && !o.programs.includes(prog.name)) continue;
      for (const run of prog.runs) {
        for (const e of engines) if (!run.engines || run.engines.includes(e)) out.push(itemName(name, e, prog.name, run.name));
        if (o.reference ?? true) out.push(itemName(name, 'ref', prog.name, run.name));
      }
    }
  }
  return out;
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
  const items = o.items ?? new Items();
  const known = o.until === 'fetch' || o.until === 'build' ? [] : campaignItems(o);
  if (o.until !== 'fetch' && o.until !== 'build') items.unknown(known, i => i.split('/').slice(0, 2).join('/'));
  /** a project's runs of a program: their items, on the engines asked for and the reference (whether it runs or not) */
  const runItems = (project: string, prog: ReturnType<typeof expand>[number]) =>
    prog.runs.flatMap(run => [
      ...engines.filter(e => !run.engines || run.engines.includes(e)).map(e => ({ run, engine: e as Engine | 'ref', item: itemName(project, e, prog.name, run.name) })),
      ...((o.reference ?? true) ? [{ run, engine: 'ref' as const, item: itemName(project, 'ref', prog.name, run.name) }] : []),
    ]);
  const failAll = (list: { engine: Engine | 'ref'; item: string }[], project: string, error: string, ms = 0, outcome: 'fail' | 'error' = 'fail') => {
    for (const x of list) items.record({ item: x.item, key: `${project}/${x.engine}`, outcome, ms, error });
  };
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
      if (o.until !== 'fetch' && o.until !== 'build') for (const prog of expand(p.m)) failAll(runItems(name, prog), name, `fetch: ${r.fetchError}`, 0, 'error');
    }
  }
  if (o.until === 'fetch') return results;

  // build
  const libc = reference ? await buildRefLibc() : null;
  const built: { p: Project; prog: ReturnType<typeof expand>[number]; res: ProgramResult; dir: string }[] = [];
  /** the runs a job wants, and whether each needs the reference's run (wanted itself, or compared with it) */
  const wanted = (project: string, prog: ReturnType<typeof expand>[number]) => runItems(project, prog).filter(x => items.wants(x.item));
  const needsRef = (project: string, prog: ReturnType<typeof expand>[number], run: { name: string; check: { reference?: unknown } }) =>
    wanted(project, prog).some(x => x.run.name === run.name && (x.engine === 'ref' || !!run.check.reference));
  for (const { p, r } of projects)
    for (const prog of expand(p.m)) {
      if (o.programs?.length && !o.programs.includes(prog.name)) continue;
      const want = wanted(p.m.name, prog);
      if (!want.length) continue;
      const dir = join(work, p.m.name, prog.name);
      mkdirSync(dir, { recursive: true });
      const ctkc = want.some(x => x.engine !== 'ref') ? buildCtkc(p, prog, join(dir, 'ctkc.mid')) : { ok: false, ms: 0, error: 'not built: no run of it on an engine was asked for' };
      log(`${p.m.name}/${prog.name}: ctk-c ${ctkc.ok ? `${ctkc.bytes} bytes, ${ctkc.lines} lines, ${Math.round(ctkc.ms)} ms` : `${ctkc.class}: ${ctkc.error}`}`);
      if (ctkc.ok && o.roundtrip) {
        const t0 = performance.now();
        const rt = wasmBinary(readProgram(ctkc.wasm!));
        ctkc.wasm = join(dir, 'ctkc.rt.wasm');
        writeFileSync(ctkc.wasm, rt);
        log(`${p.m.name}/${prog.name}: emitted as Wasm ${rt.length} bytes, ${Math.round(performance.now() - t0)} ms`);
      }
      const ref = libc && prog.runs.some(run => needsRef(p.m.name, prog, run)) ? await buildRef(p, prog, join(dir, 'ref.wasm'), join(dir, 'ref-obj'), libc, jobs) : null;
      if (ref) log(`${p.m.name}/${prog.name}: reference ${ref.ok ? `${ref.bytes} bytes` : `${ref.class}: ${ref.error}`}`);
      const res: ProgramResult = { program: prog.name, ctkc, ref, runs: [] };
      r.programs.push(res);
      built.push({ p, prog, res, dir });
      if (o.until !== 'build') {
        // a build that failed fails every run it had (report.ts's tally counts it once per run)
        if (!ctkc.ok) failAll(want.filter(x => x.engine !== 'ref'), p.m.name, `${ctkc.class}: ${ctkc.error}`, ctkc.ms);
        if ((o.reference ?? true) && !libc) failAll(want.filter(x => x.engine === 'ref'), p.m.name, 'no reference build: clang or rust-lld is missing on this machine', 0, 'error');
      }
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
      const gcRoots = sharedOptions(flags(b.p, b.prog).shared).gcRoots;
      const err = nativeModule(b.res.ref.wasm!, refSo, gcRoots);
      if (err) {
        b.res.ref = { ...b.res.ref, ok: false, error: `the native engine on the reference: ${err}`, class: 'reference build failed' };
        refSo = null;
      }
    }
    if (b.res.ref && !b.res.ref.ok) failAll(wanted(b.p.m.name, b.prog).filter(x => x.engine === 'ref'), b.p.m.name, `${b.res.ref.class}: ${b.res.ref.error}`, b.res.ref.ms);
    if (so === null && b.res.nativeError) failAll(wanted(b.p.m.name, b.prog).filter(x => x.engine === 'native'), b.p.m.name, `engine error: ${b.res.nativeError}`, 0, 'error');
    // an expected stdout kept in a file (manifest.ts: stdoutFile), read once
    for (const run of b.prog.runs) if (run.check.stdoutFile) run.check.stdoutEquals = readFileSync(pathOf(b.p, run.check.stdoutFile), 'latin1');
    b.prog.runs.forEach((run, runIndex) => {
      b.res.runs.push({ name: run.name, verdicts: {} });
      const want = engines.filter(e => !run.engines || run.engines.includes(e));
      const base = { p: b.p, program: b.prog.name, run, res: b.res, runIndex };
      if (refSo && needsRef(b.p.m.name, b.prog, run)) tasks.push({ ...base, engine: 'ref', module: refSo, dir: join(b.dir, run.name, 'ref') });
      if (!b.res.ctkc.ok) return;
      for (const e of want) {
        if (!items.wants(itemName(b.p.m.name, e, b.prog.name, run.name))) continue;
        if (e === 'native' && !so) continue;
        tasks.push({ ...base, engine: e, module: e === 'native' ? so! : e === 'v8' ? v8! : b.res.ctkc.wasm!, dir: join(b.dir, run.name, e) });
      }
    });
  }
  log(`running ${tasks.length} runs, ${jobs} at a time`);
  let done = 0;
  const runKey = (t: Task & { runIndex: number }, engine: Engine | 'ref' = t.engine) => `${t.p.m.name}/${t.program}/${t.runIndex}/${engine}`;
  const byKey = new Map<string, { raw: Raw; dir: string }>();
  const hasRef = new Set(tasks.filter(t => t.engine === 'ref').map(t => runKey(t)));
  const unjudged = new Set(tasks);
  // a run is judged as soon as it and its reference's run (when it has one) have ended: its item line goes out then
  const judgeReady = () => {
    for (const t of unjudged) {
      const raw = byKey.get(runKey(t));
      if (!raw) continue;
      const refKey = runKey(t, 'ref');
      if (t.engine !== 'ref' && hasRef.has(refKey) && !byKey.has(refKey)) continue;
      unjudged.delete(t);
      const v = judge(t.run, raw.raw, t.dir, byKey.get(refKey) ?? null, t.engine === 'ref');
      t.res.runs[t.runIndex].verdicts[t.engine] = { ...v, ms: Math.round(raw.raw.ms), code: raw.raw.code };
      items.record({
        item: itemName(t.p.m.name, t.engine, t.program, t.run.name),
        key: `${t.p.m.name}/${t.engine}`,
        outcome: v.status === 'pass' ? 'pass' : raw.raw.timedOut ? 'timeout' : 'fail',
        ms: raw.raw.ms,
        ...(v.status === 'pass' ? {} : { error: `${v.class}: ${v.detail ?? ''}` }),
      });
    }
  };
  await pool(tasks, jobs, async t => {
    const r = await runTask(t);
    byKey.set(runKey(t), { raw: r, dir: t.dir });
    judgeReady();
    done++;
    if (done % 20 === 0 || done === tasks.length) log(`  ${done}/${tasks.length}`);
    return r;
  });
  judgeReady();
  writeFileSync(join(work, 'results.json'), JSON.stringify(results, null, 1));
  return results;
}

// ------------------------------------------------------------------ the command line
async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const valued = new Set(['--engines', '--jobs', '--work', '--programs', '--manifests', '--third-party']);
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
  if (rest.includes('--list-items')) {
    printItems(campaignItems(o));
    return 0;
  }
  if (cmd === 'run' || cmd === 'all') o.items = Items.fromEnv();
  const work = o.work ?? DEFAULT_WORK;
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
      return res.projects.some(p => p.fetchError) ? 1 : 0;
    }
    case 'all': {
      const res = await campaign(o);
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
