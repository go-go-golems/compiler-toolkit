// corpus.ts — apps/js's corpus (apps/js/corpus/*.js, node's output beside each as <name>.stdout) through QuickJS on
// ctk-c, natively (CTK-JS-020 design-doc/01 §10.3): the `qjs/corpus` suite.
//
//   node --conditions=ctk-source tools/corpus.ts --list-items           the items, `<engine>/<program>`, one per line
//   node --conditions=ctk-source tools/corpus.ts [item …] [--jobs N] [--work DIR] [--records FILE]
//
// Engines: `interp`, QuickJS's interpreter as ctk-c compiles it: the program is compiled to bytecode by QuickJS
// (--compile), read back and run (--run-bytecode), which is the pipeline of a built program less the specializer;
// `spec`, the program built with an image and a stub per function in the subset and the stubs specialized by CTK-045's
// pass (src/build.ts's buildProgram), run from its embedded bytecode. A
// program passes when its stdout equals node's, byte for byte, and it exits 0, or 1 with an uncaught exception (as
// exceptions.js, throw.js and trycatch.js end under node too), whose `uncaught <String(e)>` line then ends stdout, as
// the corpus's .stdout files have it. A `spec` item passes when its stdout and ending equal `interp`'s on the same
// program (QuickJS interpreted is the reference of the specialized engine: design-doc/01 §10.2), so a known gap of
// interp is no failure of spec; its record names how many functions were specialized and bound. Each spec item builds
// QuickJS again with the program (about a minute), in a child process of its own (--spec-one NAME), so that --jobs
// builds run at once.
//
// $GATED_ITEMS names a file of items (the gate's contract), $GATED_RESULTS the records file (one `ctk-records/2` line
// per item, key = the engine). The exit status is 0 when every item ran to a verdict, whatever the verdicts.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { APP, buildProgram, buildQuickJS, runQjsAsync, uncaught } from '../src/index.ts';
import type { NativeRun, QuickJSBuild } from '../src/index.ts';

/** apps/js's corpus: data this suite reads (the gate's `inputs.paths`), not code: apps/qjs does not depend on apps/js */
export const CORPUS = join(APP, '..', 'js', 'corpus');
export const ENGINES = ['interp', 'spec'] as const;
type Engine = (typeof ENGINES)[number];

const INSPECT = "QuickJS's console.log formats objects and arrays its own way (strings in double quotes, no class name, `[  ]`)";
const MESSAGES = "QuickJS's error messages are not V8's";
/**
 * Programs whose output under QuickJS cannot equal node's, and why (design-doc/01 §10.3: a known gap is listed here
 * with its reason; it still fails, and the counts are the gate). Each was checked against QuickJS built by gcc from
 * the same sources (qjs-main.c included): the same stdout, stderr and exit status on all 56 programs (build diary,
 * step 3), so none of these is ctk-c's.
 */
export const KNOWN_GAPS: Record<string, string> = {
  maps: "V8's natives syntax (%HaveSameMap), which only node with --allow-natives-syntax parses",
  format: "console.log's format directives (%s, %d) are node's; QuickJS prints the string as it is",
  iterators: `${INSPECT}; and QuickJS's spread reads Symbol.iterator twice (a getter that answers once throws)`,
  strmethods: 'a lone surrogate printed: QuickJS writes its WTF-8 bytes, node U+FFFD',
  coercions: MESSAGES,
  collections: MESSAGES,
  json: MESSAGES,
  tofixed: MESSAGES,
  trycatch: MESSAGES,
  uri: MESSAGES,
  conversions: INSPECT,
  fieldreps: INSPECT,
  indexed: INSPECT,
  inspect: INSPECT,
  literals: INSPECT,
  objects: INSPECT,
  regexps: INSPECT,
  regexpstrings: INSPECT,
  symbols: INSPECT,
};

export function programs(): string[] {
  return readdirSync(CORPUS)
    .filter(f => f.endsWith('.js') && existsSync(join(CORPUS, f.replace(/\.js$/, '.stdout'))))
    .map(f => f.slice(0, -3))
    .sort();
}

export interface Result {
  outcome: 'pass' | 'fail';
  why?: string;
  ms: number;
}

/** what a run printed, as the corpus records it: stdout, then `uncaught <String(e)>` when it ended with an uncaught
 * exception; or why the run is not a program's ending (a crash, a timeout, another status) */
function ending(r: NativeRun): { out: string } | { why: string } {
  if (r.signal) return { why: `killed (${r.signal})` };
  // a program may end with an uncaught exception, as some do under node (exit 1, the stdout before it compared); any
  // other status is a failure
  const u = uncaught(r);
  if (r.code !== 0 && !(r.code === 1 && u)) return { why: `exit ${r.code}: ${r.stderr.slice(0, 200)}` };
  // the corpus's convention (apps/js's runtime): an uncaught exception ends stdout with `uncaught <String(e)>`
  return { out: u ? `${r.stdout}uncaught ${u.message}\n` : r.stdout };
}

function firstDifference(got: string, want: string, whose: string): string {
  const a = got.split('\n'),
    e = want.split('\n');
  const i = a.findIndex((l, k) => l !== e[k]);
  return `stdout differs from ${whose} at line ${i + 1}: ${JSON.stringify(a[i]?.slice(0, 120))}, ${whose}: ${JSON.stringify(e[i]?.slice(0, 120))}`;
}

/** one program on interp: compiled by QuickJS, run from its bytecode; its ending, or why there is none */
async function interpEnding(b: QuickJSBuild, name: string, dir: string): Promise<{ out: string } | { why: string }> {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.js`), readFileSync(join(CORPUS, `${name}.js`)));
  const c = await runQjsAsync(b, ['--compile', `${name}.js`, `${name}.bin`], { dir, timeout: 60_000 });
  if (c.code !== 0) {
    const u = uncaught(c);
    return { why: `does not compile: ${u ? `${u.name}: ${u.message}` : `exit ${c.code} ${c.signal ?? ''} ${c.stderr.slice(0, 200)}`}` };
  }
  return ending(await runQjsAsync(b, ['--run-bytecode', `${name}.bin`], { dir, timeout: 120_000 }));
}

/** one program on interp, against node's stdout */
export async function runInterp(b: QuickJSBuild, name: string, work: string): Promise<Result> {
  const t0 = Date.now();
  const e = await interpEnding(b, name, join(work, name));
  const want = readFileSync(join(CORPUS, `${name}.stdout`), 'latin1');
  const why = 'why' in e ? e.why : e.out === want ? undefined : firstDifference(e.out, want, "node's");
  const gap = KNOWN_GAPS[name];
  return why ? { outcome: 'fail', why: gap ? `known gap (${gap}): ${why}` : why, ms: Date.now() - t0 } : { outcome: 'pass', ms: Date.now() - t0 };
}

/** one program on spec (in this process: --spec-one): built with its functions specialized, run, against interp */
export async function runSpec(b: QuickJSBuild, name: string, work: string): Promise<Result> {
  const t0 = Date.now();
  const dir = join(work, name);
  const ref = await interpEnding(b, name, join(dir, 'interp'));
  let pb;
  try {
    pb = buildProgram(readFileSync(join(CORPUS, `${name}.js`), 'utf8'), name.replace(/\W/g, '_'), { work: dir, specialize: true });
  } catch (e) {
    return { outcome: 'fail', why: `not built: ${String((e as Error).message ?? e).split('\n')[0].slice(0, 200)}`, ms: Date.now() - t0 };
  }
  const r = await runQjsAsync(pb, [], { dir, timeout: 120_000, env: ['CTK_QJS_STATS=1'] });
  const e = ending(r);
  const stubs = pb.functions.filter(f => f.why === null).length;
  const spec = pb.functions.filter(f => f.specialized).length;
  const bound = /ctk-qjs: (\d+) of (\d+) functions bound/.exec(r.stderr);
  const note = `${spec} of ${pb.functions.length} functions specialized (${stubs} with a stub), ${bound ? bound[1] : '?'} bound`;
  const why = 'why' in e ? e.why : 'why' in ref ? `interp has no ending to compare with: ${ref.why}` : e.out === ref.out ? undefined : firstDifference(e.out, ref.out, 'interp');
  return why ? { outcome: 'fail', why: `${why} (${note})`, ms: Date.now() - t0 } : { outcome: 'pass', why: note, ms: Date.now() - t0 };
}

/** a spec item in a child process (this file with --spec-one): its result as JSON on stdout */
function specChild(name: string, work: string): Promise<Result> {
  return new Promise(resolve => {
    const t0 = Date.now();
    // a build of QuickJS with its specializer takes more heap than node's default
    const child = spawn(process.execPath, [...process.execArgv, '--max-old-space-size=12000', fileURLToPath(import.meta.url), '--spec-one', name, '--work', work], { stdio: ['ignore', 'pipe', 'inherit'] });
    const out: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.on('close', code => {
      const line = Buffer.concat(out).toString('utf8').trim().split('\n').pop() ?? '';
      try {
        resolve(JSON.parse(line) as Result);
      } catch {
        resolve({ outcome: 'fail', why: `the build process ended with status ${code} and no result`, ms: Date.now() - t0 });
      }
    });
  });
}

async function main(args: string[]): Promise<void> {
  const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  if (args[0] === '--spec-one') {
    const b = buildQuickJS({ log: s => process.stderr.write(s + '\n') });
    process.stdout.write(JSON.stringify(await runSpec(b, args[1], resolve(opt('--work') ?? join(APP, 'out', 'corpus', 'spec')))) + '\n');
    return;
  }
  const all = ENGINES.flatMap(e => programs().map(p => `${e}/${p}`));
  if (args.includes('--list-items')) {
    process.stdout.write(all.join('\n') + '\n');
    return;
  }
  const named = args.filter((a, i) => !a.startsWith('--') && !['--jobs', '--work', '--records'].includes(args[i - 1]));
  const gated = process.env['GATED_ITEMS'];
  const asked = gated && existsSync(gated) ? readFileSync(gated, 'utf8').split('\n').filter(Boolean) : named;
  const items = asked.length ? asked.map(a => (a.includes('/') ? a : `interp/${a}`)) : all;
  const work = resolve(opt('--work') ?? join(APP, 'out', 'corpus'));
  const records = opt('--records') ?? process.env['GATED_RESULTS'];
  const jobs = Math.max(1, Number(opt('--jobs') ?? 2));
  const b = buildQuickJS({ log: s => process.stderr.write(s + '\n') });
  let pass = 0;
  const queue = [...items];
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [engine, name] = item.split('/') as [Engine, string];
      const r = engine === 'interp' ? await runInterp(b, name, join(work, engine)) : engine === 'spec' ? await specChild(name, join(work, engine)) : { outcome: 'fail' as const, why: `no engine ${engine}`, ms: 0 };
      if (r.outcome === 'pass') pass++;
      process.stderr.write(`${r.outcome === 'pass' ? 'pass' : 'FAIL'} ${item} (${r.ms} ms)${r.why ? `: ${r.why}` : ''}\n`);
      if (records) appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item, key: engine, outcome: r.outcome, ms: r.ms, ...(r.why ? { error: r.why } : {}) }) + '\n');
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  process.stderr.write(`qjs/corpus: ${pass} of ${items.length} pass\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
