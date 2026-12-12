// ladder.ts — `npm run ladder -w apps/js [rung…]`: the package ladder (CTK-JS-001 design §7). For each rung of
// manifest.json, its driver (drivers/<rung>.js) is bundled with its packages by esbuild into one program, the program is
// captured under node v22.23.5 (capture.ts: the bytecode of every function that ran, and what it printed), and the
// captured bytecode is imported, translated to ign and interpreted with the host's values; the rung runs when the
// interpreter prints exactly what node printed. For each rung it reports that, the functions of the program (those
// node compiled during the capture), how many were translated, and what kept the others from it, by bytecode.
//
//   --work DIR        where the bundles go (default: a new directory under the system's temporary one; kept)
//   --offline         do not download: the packages must be in place (node ladder/fetch.ts)
//   --records FILE    append ctk-records/2 lines per rung: item `<rung>` key `interp`, and items `<rung>/mid`,
//                     `<rung>/wasm`, `<rung>/native` (keys `mid`, `wasm`, `native`) for the program compiled whole
//                     (CTK-JS-003); $GATED_RESULTS does the same. One item per line: the gate keeps the first line of
//                     each item (CTK-JS-004)
// The compiled columns (CTK-JS-003 design-doc/01 §9): the program compiled whole (whole.ts) and run on each engine when
// every function compiles; otherwise each column fails with the ops that keep the program from compiling whole.
//   --list-items      print the items, one per line, and run nothing (the gate's lister): each rung, and each rung's
//                     compiled columns `<rung>/<engine>`
// The front-end columns (CTK-JS-019): the same bundle compiled from its source by our own front end (src/front), with
// every function and no capture, run on ign's interpreter (`<rung>/front`, key `front`) and compiled whole on native
// code (`<rung>/front-native`, key `front-native`); node's output is the capture's.
// $GATED_ITEMS names a file of the items to run (the gate's contract); rungs given as arguments do the same. An item
// runs its rung (all its columns).
// It exits 0 when every rung ran to a verdict, whatever the verdicts: the records carry them.

import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { Console } from 'node:console';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { buildSync } from 'esbuild';
import { capture, compileWhole, HostRuntime, importProgram, isInternal, NO_NATIVE, runWhole, translate, WHOLE_ENGINES } from '../src/index.ts';
import type { WholeEngine } from '../src/index.ts';
import { compileSource } from '../src/front/generate.ts';
import { fetchLadder, LADDER, MANIFEST } from './fetch.ts';
import type { Rung } from './fetch.ts';

export interface RungResult {
  rung: string;
  /** pass: node's output; fail: a different output, or the program could not run; error: the harness failed */
  outcome: 'pass' | 'fail' | 'error';
  why: string;
  /** the program's functions (node compiled them during the capture) and those translated to ign */
  functions: number;
  translated: number;
  /** what refused the others: by bytecode, the functions it refused and one example */
  refused: Map<string, { count: number; example: string }>;
  ms: number;
  /** the program compiled whole, per engine: its outcome and why */
  compiled: Map<WholeEngine, { outcome: 'pass' | 'fail' | 'error'; why: string; ms: number }>;
  /** through our own front end: on ign (`front`) and compiled whole on native code (`front-native`) */
  front: Map<FrontColumn, { outcome: 'pass' | 'fail' | 'error'; why: string; ms: number }>;
}

export type FrontColumn = 'front' | 'front-native';
export const FRONT_COLUMNS: readonly FrontColumn[] = ['front', 'front-native'];

/** what refused a function: its bytecode's name and the reason, from an UnsupportedError's message */
function refusal(message: string): [string, string] {
  // `<fn> @<offset>: <instruction>: <why>`
  const m = /^.*? @\d+: ([A-Za-z.]+)[^:]*: (.*)$/.exec(message);
  return m ? [m[1], m[2]] : ['?', message];
}

/** the first line where two outputs differ, for a report */
function firstDifference(got: string, want: string): string {
  const a = got.split('\n'), b = want.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) return `line ${i + 1}: printed ${JSON.stringify((a[i] ?? '<nothing>').slice(0, 200))}, node ${JSON.stringify((b[i] ?? '<nothing>').slice(0, 200))}`;
  return 'the same lines';
}

export function bundle(rung: Rung, modules: string, work: string): string {
  const entry = join(work, `${rung.name}.driver.js`);
  copyFileSync(join(LADDER, 'drivers', `${rung.name}.js`), entry);
  const out = join(work, `${rung.name}.bundle.js`);
  // production builds: a package's index chooses one by process.env.NODE_ENV, and esbuild drops the other
  const alias = Object.fromEntries(Object.entries(rung.alias ?? {}).map(([k, v]) => [k, join(modules, v)]));
  buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'iife', nodePaths: [modules], outfile: out, absWorkingDir: work, logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' }, alias });
  return out;
}

export function runRung(rung: Rung, modules: string, work: string): RungResult {
  const t0 = Date.now();
  const r: RungResult = { rung: rung.name, outcome: 'fail', why: '', functions: 0, translated: 0, refused: new Map(), ms: 0, compiled: new Map(), front: new Map() };
  try {
    const file = bundle(rung, modules, work);
    const c = capture(file, { timeout: 120000 });
    if (c.status !== 0) throw new Error(`node exited with ${c.status}: ${c.stderr.slice(0, 500)}`);
    const program = importProgram(c.listing, readFileSync(file, 'utf8'));
    const { module, skipped } = translate(program);
    r.functions = program.functions.size;
    r.translated = module.fns.length;
    for (const s of skipped) {
      const [bytecode, why] = refusal(s.error.message);
      const e = r.refused.get(bytecode) ?? { count: 0, example: `${s.fn}: ${why}` };
      e.count++;
      r.refused.set(bytecode, e);
    }
    let out = '';
    const sink = new Writable({
      write(chunk, _encoding, done) {
        out += chunk;
        done();
      },
    });
    const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
    try {
      rt.runMain(text => (out += text));
    } catch (e) {
      if (!isInternal(e)) throw e;
      r.why = `the interpreter stopped: ${String(e).split('\n')[0]}`;
      return r;
    }
    if (out === c.stdout) {
      r.outcome = 'pass';
      r.why = 'node\'s output';
    } else r.why = `a different output: ${firstDifference(out, c.stdout)}`;
    writeFileSync(join(work, `${rung.name}.stdout`), c.stdout);
    runCompiled(r, module, c.stdout, skipped.length);
    runFront(r, readFileSync(file, 'utf8'), c.stdout);
    return r;
  } catch (e) {
    r.outcome = 'error';
    r.why = String((e as Error)?.stack ?? e).split('\n').slice(0, 3).join(' | ');
    return r;
  } finally {
    r.ms = Date.now() - t0;
  }
}

/** the compiled columns: the program compiled whole, run on each engine when nothing was refused */
function runCompiled(r: RungResult, module: Parameters<typeof compileWhole>[0], stdout: string, untranslated: number): void {
  const t0 = Date.now();
  const all = (outcome: 'fail' | 'error', why: string) => {
    for (const e of WHOLE_ENGINES) r.compiled.set(e, { outcome, why, ms: Date.now() - t0 });
  };
  let p: ReturnType<typeof compileWhole>;
  try {
    p = compileWhole(module);
  } catch (e) {
    return all('error', `compiling whole failed: ${String(e).split('\n')[0]}`);
  }
  if (p.rejected.size || untranslated) {
    // the ops that refused functions, by how many functions each refused
    const ops = new Map<string, number>();
    for (const why of p.rejected.values()) {
      const op = /(?:^|: )(\S+)(?: \S+)? is not compiled yet/.exec(why)?.[1] ?? why.slice(0, 60);
      ops.set(op, (ops.get(op) ?? 0) + 1);
    }
    const by = [...ops].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(', ');
    return all('fail', `not compiled whole: ${p.rejected.size} of ${p.compiled.length + p.rejected.size} functions refused (${by})${untranslated ? `, ${untranslated} not translated` : ''}`);
  }
  for (const e of WHOLE_ENGINES) {
    const t = Date.now();
    if (e === 'native' && NO_NATIVE) continue;
    try {
      const w = runWhole(p, e);
      const ok = w.stdout === stdout && w.code === 0;
      r.compiled.set(e, { outcome: ok ? 'pass' : 'fail', why: ok ? "node's output" : `exit ${w.code}, ${firstDifference(w.stdout, stdout)} ${w.stderr.slice(0, 200)}`, ms: Date.now() - t });
    } catch (x) {
      r.compiled.set(e, { outcome: 'error', why: String(x).split('\n')[0], ms: Date.now() - t });
    }
  }
}

/** the program through our own front end (CTK-JS-019): every function compiled from the source, on ign, then whole on
 * native code */
export function runFront(r: RungResult, source: string, stdout: string): void {
  let t = Date.now();
  const set = (col: FrontColumn, outcome: 'pass' | 'fail' | 'error', why: string) => {
    r.front.set(col, { outcome, why, ms: Date.now() - t });
    t = Date.now();
  };
  let module: ReturnType<typeof translate>['module'];
  let left: string[];
  try {
    const { program, refused } = compileSource(source);
    const tr = translate(program);
    module = tr.module;
    left = [...refused.map(x => `${x.fn}: ${x.error.message}`), ...tr.skipped.map(x => x.error.message)];
  } catch (e) {
    for (const col of FRONT_COLUMNS) set(col, 'error', `the front end failed: ${String(e).split('\n')[0]}`);
    return;
  }
  let out = '';
  const sink = new Writable({
    write(chunk, _encoding, done) {
      out += chunk;
      done();
    },
  });
  const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
  try {
    rt.runMain(text => (out += text));
    if (out === stdout) set('front', 'pass', "node's output");
    else set('front', 'fail', `a different output: ${firstDifference(out, stdout)}${left.length ? `; left out: ${left.length} (${left[0]})` : ''}`);
  } catch (e) {
    if (!isInternal(e)) throw e;
    set('front', 'fail', `the interpreter stopped: ${String(e).split('\n')[0]}${left.length ? `; left out: ${left.length} (${left[0]})` : ''}`);
  }
  // CTK_FRONT_NO_NATIVE: the ign column alone (a quick look while the front end is worked on)
  if (NO_NATIVE || process.env['CTK_FRONT_NO_NATIVE']) return;
  try {
    const p = compileWhole(module);
    if (p.rejected.size) {
      const [fn, why] = [...p.rejected][0];
      return set('front-native', 'fail', `not compiled whole: ${p.rejected.size} functions refused (${fn}: ${why.slice(0, 120)})`);
    }
    const w = runWhole(p, 'native');
    const ok = w.stdout === stdout && w.code === 0;
    set('front-native', ok ? 'pass' : 'fail', ok ? "node's output" : `exit ${w.code}, ${firstDifference(w.stdout, stdout)} ${w.stderr.slice(0, 200)}`);
  } catch (e) {
    set('front-native', 'error', String(e).split('\n')[0]);
  }
}

/** the coverage table (design §7.2) */
export function report(results: RungResult[]): string {
  const lines = ['rung             runs  functions  translated  refused by (functions)'];
  for (const r of results) {
    const by = [...r.refused].sort((a, b) => b[1].count - a[1].count).map(([k, v]) => `${k} ${v.count}`).join(', ');
    lines.push(`${r.rung.padEnd(16)} ${(r.outcome === 'pass' ? 'yes' : r.outcome === 'error' ? 'ERROR' : 'no').padEnd(5)} ${String(r.functions).padStart(9)}  ${String(r.translated).padStart(10)}  ${by || '-'}`);
  }
  lines.push('');
  for (const r of results) {
    lines.push(`${r.rung}: ${r.why}`);
    for (const [e, c] of r.compiled) lines.push(`  compiled (${e}): ${c.outcome}, ${c.why}`);
    for (const [e, c] of r.front) lines.push(`  our front end (${e}): ${c.outcome}, ${c.why}`);
    for (const [k, v] of r.refused) lines.push(`  ${k}: ${v.example}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  if (args.includes('--list-items')) {
    for (const r of MANIFEST.rungs) for (const item of [r.name, ...WHOLE_ENGINES.filter(e => e !== 'native' || !NO_NATIVE).map(e => `${r.name}/${e}`), ...FRONT_COLUMNS.filter(e => e !== 'front-native' || !NO_NATIVE).map(e => `${r.name}/${e}`)]) console.log(item);
    process.exit(0);
  }
  const named = args.filter((a, i) => !a.startsWith('--') && !['--work', '--records'].includes(args[i - 1]));
  const items = process.env['GATED_ITEMS'] && existsSync(process.env['GATED_ITEMS']) ? readFileSync(process.env['GATED_ITEMS'], 'utf8').split('\n').filter(Boolean) : named;
  const rungs = items.length ? MANIFEST.rungs.filter(r => items.some(i => i === r.name || i.startsWith(`${r.name}/`))) : MANIFEST.rungs;
  const work = opt('--work') ?? mkdtempSync(join(tmpdir(), 'ctk-js-ladder-'));
  mkdirSync(work, { recursive: true });
  const modules = fetchLadder({ offline: args.includes('--offline'), log: s => console.error(s) });
  const records = opt('--records') ?? process.env['GATED_RESULTS'];
  const results: RungResult[] = [];
  for (const rung of rungs) {
    const r = runRung(rung, modules, work);
    results.push(r);
    console.error(`${r.rung}: ${r.outcome} (${r.translated}/${r.functions} functions translated) ${r.why}`);
    if (records) {
      appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item: r.rung, key: 'interp', outcome: r.outcome, ms: r.ms, ...(r.outcome === 'pass' ? {} : { error: r.why }) }) + '\n');
      for (const [e, c] of [...r.compiled, ...r.front]) appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item: `${r.rung}/${e}`, key: e, outcome: c.outcome, ms: c.ms, ...(c.outcome === 'pass' ? {} : { error: c.why }) }) + '\n');
    }
  }
  console.log(report(results));
  console.log(`\nbundles in ${work}`);
}
