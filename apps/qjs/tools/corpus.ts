// corpus.ts — apps/js's corpus (apps/js/corpus/*.js, node's output beside each as <name>.stdout) through QuickJS on
// ctk-c, natively (CTK-JS-020 design-doc/01 §10.3): the `qjs/corpus` suite.
//
//   node --conditions=ctk-source tools/corpus.ts --list-items           the items, `<engine>/<program>`, one per line
//   node --conditions=ctk-source tools/corpus.ts [item …] [--jobs N] [--work DIR] [--records FILE]
//
// Engines: `interp`, QuickJS's interpreter as ctk-c compiles it: the program is compiled to bytecode by QuickJS
// (--compile), read back and run (--run-bytecode), which is the pipeline of a built program less the specializer. A
// program passes when its stdout equals node's, byte for byte, and it exits 0, or 1 with an uncaught exception (as
// exceptions.js, throw.js and trycatch.js end under node too), whose `uncaught <String(e)>` line then ends stdout, as
// the corpus's .stdout files have it. `spec` (the program's functions
// specialized) is phase B's (design-doc/01 §11.2).
//
// $GATED_ITEMS names a file of items (the gate's contract), $GATED_RESULTS the records file (one `ctk-records/2` line
// per item, key = the engine). The exit status is 0 when every item ran to a verdict, whatever the verdicts.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP, buildQuickJS, runQjsAsync, uncaught } from '../src/index.ts';
import type { QuickJSBuild } from '../src/index.ts';

/** apps/js's corpus: data this suite reads (the gate's `inputs.paths`), not code: apps/qjs does not depend on apps/js */
export const CORPUS = join(APP, '..', 'js', 'corpus');
export const ENGINES = ['interp'] as const;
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

/** one program on interp: compiled by QuickJS, run from its bytecode, stdout against node's */
export async function runInterp(b: QuickJSBuild, name: string, work: string): Promise<Result> {
  const t0 = Date.now();
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.js`), readFileSync(join(CORPUS, `${name}.js`)));
  const done = (why?: string): Result => {
    const gap = KNOWN_GAPS[name];
    return why ? { outcome: 'fail', why: gap ? `known gap (${gap}): ${why}` : why, ms: Date.now() - t0 } : { outcome: 'pass', ms: Date.now() - t0 };
  };
  const c = await runQjsAsync(b, ['--compile', `${name}.js`, `${name}.bin`], { dir, timeout: 60_000 });
  if (c.code !== 0) {
    const u = uncaught(c);
    return done(`does not compile: ${u ? `${u.name}: ${u.message}` : `exit ${c.code} ${c.signal ?? ''} ${c.stderr.slice(0, 200)}`}`);
  }
  const r = await runQjsAsync(b, ['--run-bytecode', `${name}.bin`], { dir, timeout: 120_000 });
  if (r.signal) return done(`killed (${r.signal})`);
  // a program may end with an uncaught exception, as some do under node (exit 1, the stdout before it compared); any
  // other status is a failure
  const u = uncaught(r);
  if (r.code !== 0 && !(r.code === 1 && u)) return done(`exit ${r.code}: ${r.stderr.slice(0, 200)}`);
  const want = readFileSync(join(CORPUS, `${name}.stdout`), 'latin1');
  // the corpus's convention (apps/js's runtime): an uncaught exception ends stdout with `uncaught <String(e)>`
  const got = u ? `${r.stdout}uncaught ${u.message}\n` : r.stdout;
  if (got !== want) {
    const a = got.split('\n'),
      e = want.split('\n');
    const i = a.findIndex((l, k) => l !== e[k]);
    const end = u ? ` (it ended with uncaught ${u.name}: ${u.message.slice(0, 120)})` : '';
    return done(`stdout differs from node's at line ${i + 1}: ${JSON.stringify(a[i]?.slice(0, 120))}, node: ${JSON.stringify(e[i]?.slice(0, 120))}${end}`);
  }
  return done();
}

async function main(args: string[]): Promise<void> {
  const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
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
      const r = engine === 'interp' ? await runInterp(b, name, join(work, engine)) : { outcome: 'fail' as const, why: `no engine ${engine}`, ms: 0 };
      if (r.outcome === 'pass') pass++;
      process.stderr.write(`${r.outcome === 'pass' ? 'pass' : 'FAIL'} ${item} (${r.ms} ms)${r.why ? `: ${r.why}` : ''}\n`);
      if (records) appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item, key: engine, outcome: r.outcome, ms: r.ms, ...(r.why ? { error: r.why } : {}) }) + '\n');
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  process.stderr.write(`qjs/corpus: ${pass} of ${items.length} pass\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
