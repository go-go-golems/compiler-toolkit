// report.ts — the campaign's results (results.json, written by realworld.ts) as Markdown: project × engine × status,
// compile time per thousand lines, the size of the modules, and every failure with its class and first difference.
// Times are wall-clock times on whatever machine ran the campaign, which is shared: they say how long things took,
// not how fast ctk-c's code is (the benchmarks are timed separately, on a quiet machine and on the board).

import type { Engine, Manifest } from './manifest.ts';
import type { BuildOut } from './build.ts';
import type { Verdict } from './run.ts';
import { BUILDS } from './time.ts';
import type { Timing } from './time.ts';

export interface RunResult {
  name: string;
  /** by engine, 'ref' included */
  verdicts: Partial<Record<Engine | 'ref', Verdict & { ms: number; code: number | null }>>;
}

export interface ProgramResult {
  program: string;
  ctkc: BuildOut;
  ref: BuildOut | null;
  /** why the native engine could not compile the module, if it could not */
  nativeError?: string;
  runs: RunResult[];
}

export interface ProjectResult {
  manifest: Manifest;
  fetchError?: string;
  programs: ProgramResult[];
}

export interface Results {
  date: string;
  commit: string;
  engines: Engine[];
  reference: boolean;
  thirdParty: string;
  projects: ProjectResult[];
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** the status of every run of the project on `engine`: a build failure counts once per run */
function tally(pr: ProjectResult, engine: Engine | 'ref'): { pass: number; total: number; classes: Record<string, number> } {
  const t = { pass: 0, total: 0, classes: {} as Record<string, number> };
  for (const prog of pr.programs)
    for (const r of prog.runs) {
      const v = r.verdicts[engine];
      if (!v) {
        const build = engine === 'ref' ? prog.ref : prog.ctkc;
        if (build && !build.ok) {
          t.total++;
          t.classes[build.class!] = (t.classes[build.class!] ?? 0) + 1;
        }
        continue;
      }
      t.total++;
      if (v.status === 'pass') t.pass++;
      else t.classes[v.class!] = (t.classes[v.class!] ?? 0) + 1;
    }
  return t;
}

export function report(res: Results): string {
  const cols: (Engine | 'ref')[] = [...res.engines, ...(res.reference ? (['ref'] as const) : [])];
  const L: string[] = [];
  L.push('# ctk-c on real-world C', '');
  L.push(`${res.date}, commit ${res.commit}. Archives and extractions in \`${res.thirdParty}\`.`, '');
  L.push(
    'Each project is built by ctk-c and run on the engines below; `ref` is the reference build (clang --target=wasm32 with',
    "ctk-c's own C library, linked by rust-lld, run by the native engine). A run passes when its own check passes (the project's",
    "CRCs, verify functions or test results; the exit code) and, where the manifest asks for it, its output equals the",
    "reference's. A cell is passed/runs; the classes of the failures follow it.",
    '',
  );
  L.push(`| project | version | programs | ${cols.join(' | ')} |`);
  L.push(`|---|---|--:|${cols.map(() => '---').join('|')}|`);
  for (const pr of res.projects) {
    const m = pr.manifest;
    if (pr.fetchError) {
      L.push(`| ${m.title} | ${m.version} | – | ${cols.map(() => `fetch failed`).join(' | ')} |`);
      continue;
    }
    const cells = cols.map(e => {
      const t = tally(pr, e);
      const cls = Object.entries(t.classes).map(([k, n]) => `${n} ${k}`).join(', ');
      return `${t.pass}/${t.total}${cls ? ` (${cls})` : ''}`;
    });
    L.push(`| ${m.title} | ${m.version} | ${pr.programs.length} | ${cells.join(' | ')} |`);
  }
  L.push('');

  L.push('## Compile time and module size', '');
  L.push("Wall-clock time of ctk-c's `compileProgram` (preprocessing to the binary, the C library's analysis cached), on a shared machine; lines are the project's files ctk-c read (sources and the project's headers).", '');
  L.push('| project | programs | lines | ctk-c ms | ms per 1000 lines | wasm bytes ctk-c / clang |');
  L.push('|---|--:|--:|--:|--:|--:|');
  for (const pr of res.projects) {
    if (pr.fetchError) continue;
    const ok = pr.programs.filter(p => p.ctkc.ok);
    const lines = ok.reduce((s, p) => s + (p.ctkc.lines ?? 0), 0);
    const ms = ok.reduce((s, p) => s + p.ctkc.ms, 0);
    const ours = ok.reduce((s, p) => s + (p.ctkc.bytes ?? 0), 0);
    const theirs = ok.reduce((s, p) => s + (p.ref?.ok ? (p.ref.bytes ?? 0) : 0), 0);
    L.push(`| ${pr.manifest.title} | ${ok.length}/${pr.programs.length} | ${lines} | ${Math.round(ms)} | ${lines ? Math.round((ms / lines) * 1000) : '–'} | ${ours} / ${theirs || '–'} |`);
  }
  L.push('');

  L.push('## Failures', '');
  const fails: string[] = [];
  for (const pr of res.projects) {
    if (pr.fetchError) fails.push(`| ${pr.manifest.title} | – | – | – | fetch | ${cell(pr.fetchError)} |`);
    for (const prog of pr.programs) {
      if (!prog.ctkc.ok) fails.push(`| ${pr.manifest.title} | ${prog.program} | – | ctk-c | ${prog.ctkc.class} | ${cell(prog.ctkc.error ?? '')} |`);
      if (prog.ref && !prog.ref.ok) fails.push(`| ${pr.manifest.title} | ${prog.program} | – | ref | ${prog.ref.class} | ${cell(prog.ref.error ?? '')} |`);
      if (prog.nativeError) fails.push(`| ${pr.manifest.title} | ${prog.program} | – | native | engine error | ${cell(prog.nativeError)} |`);
      for (const r of prog.runs)
        for (const e of cols) {
          const v = r.verdicts[e];
          if (v && v.status !== 'pass') fails.push(`| ${pr.manifest.title} | ${prog.program} | ${r.name} | ${e} | ${v.class} | ${cell(v.detail ?? '')} |`);
        }
    }
  }
  if (fails.length) L.push('| project | program | run | engine | class | first difference or error |', '|---|---|---|---|---|---|', ...fails);
  else L.push('None.');
  L.push('');

  const wa = res.projects.flatMap(pr => (pr.manifest.workarounds ?? []).map(w => `| ${pr.manifest.title} | ${cell(w.define ? `-D${w.define}` : '')} | ${cell(w.what)} | ${cell(w.why)} |`));
  if (wa.length) L.push('## Workarounds in the manifests', '', '| project | define | what | why |', '|---|---|---|---|', ...wa, '');
  L.push('## Projects', '');
  for (const pr of res.projects) {
    const m = pr.manifest;
    L.push(`- **${m.title} ${m.version}** (${m.licence}): ${m.homepage}; ${m.archives.map(a => `\`${a.url}\` sha256 \`${a.sha256}\``).join(', ')}`);
    for (const n of m.notes ?? []) L.push(`  - ${n}`);
  }
  L.push('');
  return L.join('\n');
}

/** the `time` step's results as Markdown: median ms per build, the ratio to gcc, geometric means per project */
export function timingReport(ts: Timing[], header: string): string {
  const builds = BUILDS.filter(b => ts.some(t => t.build === b));
  const L = ['# ctk-c on real-world C: timed workloads', '', header, ''];
  L.push(`| project | program | ${builds.map(b => (b === 'gcc' ? 'gcc ms' : `${b} ms (× gcc)`)).join(' | ')} |`);
  L.push(`|---|---|${builds.map(() => '--:').join('|')}|`);
  const key = (t: Timing) => `${t.project}/${t.program}`;
  const progs = [...new Set(ts.map(key))];
  const logs: Record<string, Record<string, number[]>> = {};
  for (const k of progs) {
    const row = ts.filter(t => key(t) === k);
    const gcc = row.find(t => t.build === 'gcc')?.median ?? null;
    const project = row[0].project;
    const cells = builds.map(b => {
      const t = row.find(x => x.build === b);
      if (!t || t.median === null) return t?.error ? 'failed' : '–';
      if (b === 'gcc' || gcc === null) return `${t.median}`;
      const r = t.median / gcc;
      ((logs[project] ??= {})[b] ??= []).push(Math.log(r));
      return `${t.median} (${r.toFixed(2)})`;
    });
    L.push(`| ${project} | ${row[0].program} | ${cells.join(' | ')} |`);
  }
  L.push('', '| project | ' + builds.filter(b => b !== 'gcc').map(b => `${b} × gcc (geometric mean)`).join(' | ') + ' |');
  L.push(`|---|${builds.filter(b => b !== 'gcc').map(() => '--:').join('|')}|`);
  for (const [project, by] of Object.entries(logs))
    L.push(`| ${project} | ${builds.filter(b => b !== 'gcc').map(b => (by[b]?.length ? Math.exp(by[b].reduce((a, x) => a + x, 0) / by[b].length).toFixed(2) : '–')).join(' | ')} |`);
  const errs = ts.filter(t => t.error);
  if (errs.length) L.push('', '## Failed builds or runs', '', ...errs.map(t => `- ${t.project}/${t.program} ${t.build}: ${t.error}`));
  L.push('');
  return L.join('\n');
}
