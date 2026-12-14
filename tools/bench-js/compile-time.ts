// compile-time.ts — what apps/js's native compile takes, per stage and per pass, against the size of what it compiles
// (CTK-JS-016 design-doc/01 §5, §7 P0; the design's scripts 01, 03 and 06 made a command). For each program it
// captures it under node 22.23.5, translates it, runs compileWhole (with inline caches unless --no-ics), mid's optimizer
// on a copy (as compileNative does), the native backend for this machine (compileMid) and, unless --no-cc, cc; every
// toolkit pass on every function is timed with the function's size before it (tk.instruments), and the backend's
// allocation and emission per function come from its stats. Per program and pass, the slope of log(ms) against
// log(values) over the functions of at least --min values (1 is linear, 2 quadratic). The synthetic program is one
// function `big(o)` of k statements (`s = (s + o.pJ) | 0` on eight properties of one object, every fourth a store
// `o.pJ = s & 255`: with inline caches, each a load site with its inline entry and its miss call): its row per k, and
// each pass's slope over the k on that one function, the controlled growth curve.
//
//   bench.ts compile-time [--workloads LIST] [--rungs LIST] [--files LIST] [--synthetic K,K,…] [--ics on|off|both]
//                         [--min V] [--no-cc] [--work DIR] [--label L] [--out FILE.json]
//
// --workloads: bench-js workloads at their timed size (js.ts; `kernels`, `programs`: all of a kind); --rungs: apps/js's ladder rungs as the ladder bundles
// them (react: React's renderToString); --files: JavaScript programs. Writes FILE.json (every record, every function's
// passes), FILE.md (the tables) and FILE.csv (a row per program and stage); --out defaults to
// WORK/results/<date>-<host>-compile-time[-L].json. Timed runs: tools/bench-js/uu.sh LABEL compile-time … (uu's
// timing CPU, .gate.d/50-campaigns.ts).

import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { PassDone, PassEvent } from '@go-go-golems/compiler-toolkit';
import { compileMid } from '@go-go-golems/ctk-backend';
import { WASM3, mid } from '@go-go-golems/ctk-mid';
import { buildRuntime, hostTarget, linkArgs } from '@go-go-golems/ctk-run/native';
import { capture, compileWhole, importProgram, translate } from '@go-go-golems/ctk-js';
import { execFileSync } from 'node:child_process';
import { bundle } from '../../apps/js/ladder/ladder.ts';
import { fetchLadder, MANIFEST } from '../../apps/js/ladder/fetch.ts';
import { commit } from '@go-go-golems/ctk-bench/runner';
import { JS_WORKLOADS, jsWorkload, node22, sizeOf } from './js.ts';
import { programSource } from './programs.ts';

/** one pass (or the allocator, the emitter) on one function: the function's values before it, and its milliseconds */
export interface PassTime {
  pass: string;
  fn: string;
  values: number;
  ms: number;
}

/** what one program's compile took */
export interface CompileTimeRecord {
  program: string;
  ics: boolean;
  /** milliseconds: capture, translate, compileWhole, optimizeMid, compileMid, cc, and compileMid's own stages */
  stages: Record<string, number>;
  /** mid values of the whole module after compileWhole, after mid's optimizer; machine IR values after selection */
  values: { whole: number; mid: number; machine: number };
  functions: number;
  asmBytes: number;
  soBytes: number | null;
  /** every pass on every function (mid's optimizer: `opt:` before the pass's name) */
  passes: PassTime[];
}

/** the slope of log(ms) on log(values) over points [values, ms] (null with fewer than `least` points) */
export function slope(points: readonly (readonly [number, number])[], least = 3): number | null {
  const pts = points.filter(([x]) => x > 0);
  if (pts.length < least) return null;
  const xs = pts.map(p => Math.log(p[0])),
    ys = pts.map(p => Math.log(Math.max(p[1], 0.01)));
  const n = xs.length,
    mx = xs.reduce((a, b) => a + b) / n,
    my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0,
    sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  return sxx ? sxy / sxx : null;
}

/** per pass: functions of at least `min` values, their slope, and the pass's total ms over all functions */
export function slopes(passes: readonly PassTime[], min: number): { pass: string; functions: number; slope: number | null; total: number }[] {
  const by = new Map<string, PassTime[]>();
  for (const p of passes) {
    if (!by.has(p.pass)) by.set(p.pass, []);
    by.get(p.pass)!.push(p);
  }
  return [...by]
    .map(([pass, ps]) => {
      const big = ps.filter(p => p.values >= min);
      return { pass, functions: big.length, slope: slope(big.map(p => [p.values, p.ms] as const), 5), total: ps.reduce((a, p) => a + p.ms, 0) };
    })
    .sort((a, b) => b.total - a.total);
}

/** the synthetic program: one function `big(o)` of k statements (03-synthetic-growth.ts's `loads` shape) */
export function syntheticProgram(k: number): string {
  const lines = ['function small(x) { return (x * 3 + 1) | 0; }', 'function big(o) {', '  let s = 0;'];
  for (let i = 0; i < k; i++) {
    lines.push(`  s = (s + o.p${i % 8}) | 0;`);
    if (i % 4 === 3) lines.push(`  o.p${(i + 1) % 8} = s & 255;`);
  }
  lines.push('  return s;', '}');
  lines.push('const o = { p0: 1, p1: 2, p2: 3, p3: 4, p4: 5, p5: 6, p6: 7, p7: 8 };');
  lines.push('let t = 0;', 'for (let r = 0; r < 3; r++) t = (t + big(o)) | 0;', 'console.log(t);');
  return lines.join('\n') + '\n';
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** one program's compile, measured */
export function measure(name: string, file: string, opts: { ics: boolean; cc: boolean; work: string }): CompileTimeRecord {
  const stages: Record<string, number> = {};
  let t = performance.now();
  const lap = (k: string) => {
    const n = performance.now();
    stages[k] = r1(n - t);
    t = n;
  };
  const c = capture(file, { timeout: 600_000 });
  if (c.status !== 0) throw new Error(`${name}: node exited with ${c.status}: ${c.stderr.slice(0, 400)}`);
  lap('capture');
  const { module, skipped } = translate(importProgram(c.listing, readFileSync(file, 'utf8')));
  if (skipped.length) throw new Error(`${name}: ${skipped.length} functions not translated`);
  lap('translate');
  const p = compileWhole(module, { ics: opts.ics });
  if (p.rejected.size) throw new Error(`${name}: ${p.rejected.size} functions refused`);
  lap('compileWhole');
  const whole = p.ir.fns.reduce((n, f) => n + f.size, 0);
  const passes: PassTime[] = [];
  const sizes = new WeakMap<object, number>();
  let prefix = 'opt:';
  const perFn = {
    before: (e: PassEvent) => void ((e.kind === 'pass' || e.kind === 'rules') && e.target ? sizes.set(e.target, (e.target as { size: number }).size) : 0),
    after: (e: PassDone) => {
      if ((e.kind !== 'pass' && e.kind !== 'rules') || !e.target) return;
      passes.push({ pass: prefix + e.name, fn: (e.target as { name: string }).name, values: sizes.get(e.target) ?? 0, ms: e.self });
    },
  };
  const ir = p.ir.clone();
  t = performance.now();
  tk.instrument(perFn, () => mid.standard.run(ir));
  lap('optimizeMid');
  const midValues = ir.fns.reduce((n, f) => n + f.size, 0);
  prefix = '';
  const times: Record<string, number> = {};
  const compiled = tk.instrument(perFn, () => compileMid(p.module, ir, { target: hostTarget(), features: WASM3 }, times));
  lap('compileMid');
  for (const s of compiled.stats) {
    passes.push({ pass: 'allocate', fn: s.name, values: s.values, ms: s.ms.allocate });
    passes.push({ pass: 'emit', fn: s.name, values: s.values, ms: s.ms.emit });
  }
  let soBytes: number | null = null;
  if (opts.cc) {
    const dir = mkdtempSync(join(tmpdir(), 'ctk-compile-time-'));
    try {
      const asm = join(dir, 'program.s'),
        so = join(dir, 'program.so');
      writeFileSync(asm, compiled.asm);
      const lib = buildRuntime(join(opts.work, 'native-lib'));
      t = performance.now();
      execFileSync(process.env['CC'] || 'cc', linkArgs(asm, so, lib), { stdio: ['ignore', 'inherit', 'inherit'] });
      lap('cc');
      soBytes = statSync(so).size;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  for (const [k, v] of Object.entries(times)) stages[`compileMid.${k}`] = r1(v);
  return {
    program: name,
    ics: opts.ics,
    stages,
    values: { whole, mid: midValues, machine: compiled.stats.reduce((n, s) => n + s.values, 0) },
    functions: ir.fns.length,
    asmBytes: compiled.asm.length,
    soBytes,
    passes: passes.map(x => ({ ...x, ms: Math.round(x.ms * 100) / 100 })),
  };
}

const table = (head: string[], rows: (string | number)[][]): string[] => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)];
const fmt = (x: number | null | undefined, d = 0) => (x === null || x === undefined ? '' : d ? x.toFixed(d) : String(Math.round(x)));

/** the synthetic function's pass times at each k, and each pass's slope over the k */
export function syntheticRows(records: readonly CompileTimeRecord[]): { k: number; values: Record<string, number>; ms: Record<string, number> }[] {
  return records.map(r => {
    const k = Number(/synthetic-(\d+)/.exec(r.program)![1]);
    // `big`'s largest version (its direct entry)
    const own = r.passes.filter(p => p.fn.startsWith('big'));
    const fn = own.reduce((a, p) => (p.values > a.values ? p : a), own[0]!).fn;
    const ms: Record<string, number> = {},
      values: Record<string, number> = {};
    for (const p of own.filter(x => x.fn === fn)) {
      ms[p.pass] = (ms[p.pass] ?? 0) + p.ms;
      values[p.pass] = Math.max(values[p.pass] ?? 0, p.values);
    }
    return { k, values, ms };
  });
}

export function renderCompileTime(records: readonly CompileTimeRecord[], min: number, head: string[]): string {
  const L: string[] = [...head, ''];
  const progs = records.filter(r => !r.program.startsWith('synthetic-'));
  if (progs.length) {
    const keys = [...new Set(progs.flatMap(r => Object.keys(r.stages)))];
    L.push('## Compile time per stage (ms)', '');
    L.push(...table(['program', 'ics', 'mid values (whole → optimized)', 'machine values', ...keys, 'asm bytes', '.so bytes'], progs.map(r => [r.program, r.ics ? 'on' : 'off', `${r.values.whole} → ${r.values.mid}`, r.values.machine, ...keys.map(k => fmt(r.stages[k])), r.asmBytes, r.soBytes ?? ''])), '');
    for (const r of progs) {
      L.push(`## ${r.program} (inline caches ${r.ics ? 'on' : 'off'}): slope of log(ms) on log(values) per pass, functions of at least ${min} values`, '');
      L.push(...table(['pass', 'functions', 'slope', 'total ms (all functions)'], slopes(r.passes, min).filter(s => s.total >= 1).slice(0, 25).map(s => [s.pass, s.functions, fmt(s.slope, 2), fmt(s.total)])), '');
    }
  }
  const syn = records.filter(r => r.program.startsWith('synthetic-'));
  for (const ics of [true, false]) {
    const these = syn.filter(r => r.ics === ics);
    if (!these.length) continue;
    const rows = syntheticRows(these);
    const passes = [...new Set(rows.flatMap(r => Object.keys(r.ms)))].filter(p => rows.some(r => (r.ms[p] ?? 0) >= 1));
    L.push(`## The synthetic function big (inline caches ${ics ? 'on' : 'off'}): ms per pass on it, and each pass's slope over k`, '');
    const out = rows.map(r => [String(r.k), fmt(r.values['opt:simplify'] ?? Math.max(...Object.values(r.values))), ...passes.map(p => fmt(r.ms[p]))]);
    out.push(['slope', '', ...passes.map(p => fmt(slope(rows.filter(r => r.ms[p] !== undefined).map(r => [r.values[p]!, r.ms[p]!] as const), 2), 2))]);
    L.push(...table(['k', 'values', ...passes], out), '');
  }
  return L.join('\n') + '\n';
}

export async function compileTime(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const opt = (n: string): string | undefined => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const list = (n: string) => (opt(n) ?? '').split(',').filter(Boolean);
  const icsArg = opt('--ics') ?? 'on';
  if (!['on', 'off', 'both'].includes(icsArg)) throw new Error('--ics takes on, off or both');
  const icsList = icsArg === 'both' ? [true, false] : [icsArg === 'on'];
  const min = Number(opt('--min') ?? 1000);
  const cc = !argv.includes('--no-cc');
  const work = opt('--work') ?? join(dirname(new URL(import.meta.url).pathname), 'out');
  const label = opt('--label') ?? '';
  const progWork = join(work, 'compile-time');
  mkdirSync(progWork, { recursive: true });
  node22(true);
  const programs: { name: string; file: string }[] = [];
  const named = list('--workloads').flatMap(w => (w === 'kernels' || w === 'programs' ? JS_WORKLOADS.filter(x => `${x.kind}s` === w && x.name !== 'startup').map(x => x.name) : [w]));
  for (const w of named) {
    const wl = jsWorkload(w.replace(/^js\//, ''));
    const s = sizeOf(wl, wl.n, 'run');
    const file = join(progWork, `${wl.name}.js`);
    writeFileSync(file, wl.kind === 'kernel' ? `const N = ${s.n};\n${readFileSync(join(dirname(new URL(import.meta.url).pathname), '../../apps/js/bench', `${wl.name}.js`), 'utf8')}` : programSource(wl.name, s.consts, progWork));
    programs.push({ name: `js/${wl.name}`, file });
  }
  for (const r of list('--rungs')) {
    const rung = MANIFEST.rungs.find(x => x.name === r);
    if (!rung) throw new Error(`no ladder rung ${r}`);
    programs.push({ name: `rung/${r}`, file: bundle(rung, fetchLadder({ offline: false }), progWork) });
  }
  for (const f of list('--files')) programs.push({ name: f, file: f });
  for (const k of list('--synthetic').map(Number)) {
    const file = join(progWork, `synthetic-${k}.js`);
    writeFileSync(file, syntheticProgram(k));
    programs.push({ name: `synthetic-${k}`, file });
  }
  if (!programs.length) throw new Error('compile-time: name --workloads, --rungs, --files or --synthetic');
  const records: CompileTimeRecord[] = [];
  for (const p of programs)
    for (const ics of icsList) {
      const r = measure(p.name, p.file, { ics, cc, work: progWork });
      records.push(r);
      log(`compile-time: ${p.name} ics ${ics ? 'on' : 'off'}: ${Object.entries(r.stages).filter(([k]) => !k.includes('.')).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')} ms; ${r.values.mid} mid values`);
    }
  const started = new Date().toISOString();
  const out = opt('--out') ?? join(work, 'results', `${started.slice(0, 10)}-${hostname()}-compile-time${label ? `-${label}` : ''}.json`);
  mkdirSync(dirname(out), { recursive: true });
  const head = [`# Compile time: ${label || 'compile-time'}`, '', `${started}, ${hostname()} (${process.platform}-${process.arch}), commit ${commit()}, node ${process.version}; slopes over functions of at least ${min} values`];
  const md = renderCompileTime(records, min, head);
  writeFileSync(out, JSON.stringify({ schema: 'ctk-compile-time/1', label, started, host: hostname(), arch: process.arch, commit: commit(), min, records }, null, 1));
  writeFileSync(out.replace(/\.json$/, '.md'), md);
  const keys = [...new Set(records.flatMap(r => Object.keys(r.stages)))];
  writeFileSync(out.replace(/\.json$/, '.csv'), [['program', 'ics', 'mid_values', ...keys].join(','), ...records.map(r => [r.program, r.ics, r.values.mid, ...keys.map(k => r.stages[k] ?? '')].join(','))].join('\n') + '\n');
  process.stdout.write(md);
  return 0;
}
