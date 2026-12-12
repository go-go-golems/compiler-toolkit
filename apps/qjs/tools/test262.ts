// test262.ts — test262's language tests through QuickJS on ctk-c, natively (CTK-JS-020 design-doc/01 §10.3): the
// `test262/qjs` suite, a conformance measure reported and not gated, except that the count passed must not fall.
//
//   node --conditions=ctk-source tools/test262.ts fetch            the pinned test262 into the third-party directory
//   node --conditions=ctk-source tools/test262.ts --list-items     the items, one per line: `<engine>/<test path>`
//   node --conditions=ctk-source tools/test262.ts [item | dir …] [--engines interp,node] [--jobs N] [--records FILE]
//                                                 [--summary FILE.json] [--work DIR] [--walk-check]
//
// Data, selection and rules are CTK-JS-019's (apps/js/tools/test262.ts on branch ctk-js-019/front-end, copied here
// because that runner imports apps/js's engines; the shared parts go to one place when CTK-JS-019 is on main):
// test262 at TEST262_COMMIT (test262-pin.ts), harness/, test/language/ and LICENSE, by a shallow sparse git fetch,
// checked against TEST262_SHA256, in <third party>/test262-<first 12 of the commit>. What runs: test/language/**, less
// the tests flagged `module` or `async` and the fixtures. A test is the harness (assert.js, sta.js, its `includes`) and
// its text, in sloppy mode, or strict (`"use strict";` first) when flagged `onlyStrict`, or its text alone when `raw`.
// It passes when:
//   - `negative: {phase: parse}` (or early): QuickJS's compiler refuses the text with a SyntaxError (`--compile`, the
//     program is not run);
//   - `negative: {phase: runtime, type: T}`: the program ends with an uncaught exception whose constructor is T;
//   - otherwise: the program ends without an uncaught exception.
// No `$262` host object is defined (nor in apps/js's runner): the tests that need one fail on every engine.
//
// Engines: `interp`, QuickJS's interpreter as ctk-c compiles it, one native process per test (the program on stdin);
// `node`, a reference column for the baseline (the same text as a classic script, vm.Script's runInThisContext, in a
// node process per test: tools/node-script.ts), never an item of the gate's. `spec` (a sample through the specialized engine) is phase D's.
// --walk-check: instead of running, each test's bytecode is dumped and its depth walk (src/bytecode.ts) compared with
// QuickJS's stack_size, every function (design-doc/01 §11.1's acceptance).
//
// Items: `<engine>/<path>` (path under test/), record keys the engines. $GATED_ITEMS names a file of items (the
// gate's contract), $GATED_RESULTS the records file; arguments may also name directories. It exits 0 when every item
// ran to a verdict, whatever the verdicts; a summary (pass counts per directory, the failures' reasons counted) goes
// to stderr, and as JSON to --summary.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP, buildQuickJS, checkWalks, opcodeTable, parseDump, quickjsProject, runQjsAsync, uncaught } from '../src/index.ts';
import type { NativeRun, QuickJSBuild } from '../src/index.ts';
import { thirdParty } from '@go-go-golems/ctk-c/realworld/manifest';
import { TEST262_COMMIT, TEST262_DIR, TEST262_SHA256 } from './test262-pin.ts';

export const test262Dir = (): string => join(thirdParty(), TEST262_DIR);
const REPO = 'https://github.com/tc39/test262.git';
/** what is fetched of the repository */
const PARTS = ['harness', 'test/language', 'LICENSE'];

/** the digest of a fetched tree's files (TEST262_SHA256) */
export function contentDigest(dir: string): string {
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(join(dir, d), { withFileTypes: true })) {
      const f = `${d}/${e.name}`;
      if (e.isDirectory()) walk(f);
      else files.push(f);
    }
  };
  walk('harness');
  walk('test/language');
  files.push('LICENSE');
  files.sort();
  const h = createHash('sha256');
  for (const f of files) h.update(`${f} ${createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')}\n`);
  return h.digest('hex');
}

/** test262 in place (fetched when absent and not offline: shallow, sparse, checked, renamed into place); its directory */
export function fetchTest262(opts: { offline?: boolean; log?: (s: string) => void } = {}): string {
  const dir = test262Dir();
  if (existsSync(join(dir, 'harness', 'assert.js')) && existsSync(join(dir, 'test', 'language'))) return dir;
  if (opts.offline) throw new Error(`test262 is not in ${dir} (offline): run node tools/test262.ts fetch`);
  mkdirSync(thirdParty(), { recursive: true });
  const tmp = `${dir}.${process.pid}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const git = (...a: string[]): void => void execFileSync('git', ['-C', tmp, '-c', 'advice.detachedHead=false', ...a], { stdio: ['ignore', 'ignore', 'inherit'] });
  // the network steps again on a failure (GitHub ends a transfer now and then); git keeps what it has
  const retried = (...a: string[]): void => {
    for (let i = 1; ; i++) {
      try {
        return git(...a);
      } catch (e) {
        if (i === 5) throw e;
        opts.log?.(`git ${a[0]} failed (try ${i} of 5), again in ${5 * i} s`);
        execFileSync('sleep', [String(5 * i)]);
      }
    }
  };
  try {
    git('init', '-q');
    git('remote', 'add', 'origin', REPO);
    retried('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', TEST262_COMMIT);
    git('sparse-checkout', 'set', '--no-cone', ...PARTS.map(p => (p.includes('.') || p === 'LICENSE' ? `/${p}` : `/${p}/`)));
    retried('checkout', '-q', 'FETCH_HEAD');
    rmSync(join(tmp, '.git'), { recursive: true, force: true });
    const got = contentDigest(tmp);
    if (got !== TEST262_SHA256) throw new Error(`test262 ${TEST262_COMMIT}: its files' digest is ${got}, ${TEST262_SHA256} is pinned`);
    opts.log?.(`fetched test262 ${TEST262_COMMIT} into ${dir}`);
    renameSync(tmp, dir);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    if (!existsSync(join(dir, 'harness', 'assert.js'))) throw e;
  }
  return dir;
}

// ---------------------------------------------------------------- one test
export interface Meta {
  includes: string[];
  flags: string[];
  features: string[];
  negative: { phase: string; type: string } | null;
}

/** the frontmatter's fields this runner reads (YAML, in the forms test262 uses) */
export function parseMeta(text: string): Meta {
  const m = /\/\*---([\s\S]*?)---\*\//.exec(text);
  const meta: Meta = { includes: [], flags: [], features: [], negative: null };
  if (!m) return meta;
  const lines = m[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const f = /^(includes|flags|features|negative):\s*(.*)$/.exec(lines[i]);
    if (!f) continue;
    const key = f[1] as keyof Meta;
    if (key === 'negative') {
      const neg = { phase: '', type: '' };
      for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j++) {
        const kv = /^\s+(phase|type):\s*(\S+)/.exec(lines[j]);
        if (kv) neg[kv[1] as 'phase' | 'type'] = kv[2];
      }
      meta.negative = neg;
      continue;
    }
    const inline = /^\[(.*)\]/.exec(f[2].trim());
    if (inline) meta[key] = inline[1].split(',').map(s => s.trim()).filter(Boolean) as never;
    else {
      const list: string[] = [];
      for (let j = i + 1; j < lines.length && /^\s*-\s/.test(lines[j]); j++) list.push(lines[j].replace(/^\s*-\s*/, '').trim());
      meta[key] = list as never;
    }
  }
  return meta;
}

/** why a test is not run at all (not an item), or null */
export function notRun(meta: Meta, path: string): string | null {
  if (path.includes('_FIXTURE')) return 'a fixture';
  if (meta.flags.includes('module')) return 'a module';
  if (meta.flags.includes('async')) return 'async (no event loop)';
  if (meta.negative && meta.negative.phase === 'resolution') return 'module resolution';
  return null;
}

const harnessCache = new Map<string, string>();
function harness(dir: string, name: string): string {
  let h = harnessCache.get(name);
  if (h === undefined) harnessCache.set(name, (h = readFileSync(join(dir, 'harness', name), 'utf8')));
  return h;
}

/** the test's program: the harness and the test, as one text */
export function programOf(dir: string, text: string, meta: Meta): string {
  if (meta.flags.includes('raw')) return text;
  const strict = meta.flags.includes('onlyStrict') ? '"use strict";\n' : '';
  return strict + ['assert.js', 'sta.js', ...meta.includes].map(h => harness(dir, h)).join('\n') + '\n' + text;
}

export interface Result {
  outcome: 'pass' | 'fail';
  why?: string;
  ms: number;
}

/** what a test's run means: the rules above, on the line `uncaught <name>: <message>` its engine reports */
export function verdict(meta: Meta, early: boolean, r: NativeRun): Omit<Result, 'ms'> {
  const neg = meta.negative;
  const u = uncaught(r);
  if (r.signal) return { outcome: 'fail', why: `killed (${r.signal}): timeout or crash` };
  if (r.code !== 0 && !(r.code === 1 && u)) return { outcome: 'fail', why: `exit ${r.code}: ${r.stderr.split('\n')[0].slice(0, 200)}` };
  if (early) {
    if (!u) return { outcome: 'fail', why: `expected a ${neg!.type} at parse time, it compiled` };
    return u.name === 'SyntaxError' ? { outcome: 'pass' } : { outcome: 'fail', why: `expected a SyntaxError, the compiler threw ${u.name}` };
  }
  if (u) {
    if (neg?.phase === 'runtime' && u.name === neg.type) return { outcome: 'pass' };
    return { outcome: 'fail', why: `uncaught ${u.name}: ${u.message.slice(0, 200)}` };
  }
  if (neg) return { outcome: 'fail', why: `expected a ${neg.type} at ${neg.phase} time, it ran to its end` };
  return { outcome: 'pass' };
}

const isEarly = (meta: Meta): boolean => !!meta.negative && (meta.negative.phase === 'parse' || meta.negative.phase === 'early');

/** one test on interp: QuickJS on ctk-c, natively, the program on stdin */
async function runInterp(b: QuickJSBuild, dir: string, path: string): Promise<Result> {
  const t0 = Date.now();
  const text = readFileSync(join(dir, 'test', path), 'utf8');
  const meta = parseMeta(text);
  const early = isEarly(meta);
  const r = await runQjsAsync(b, early ? ['--compile', '-', '-'] : ['-'], { stdin: Buffer.from(programOf(dir, text, meta)), timeout: 30_000 });
  return { ...verdict(meta, early, r), ms: Date.now() - t0 };
}

function runNodeAsync(args: string[], stdin: Buffer, timeout: number): Promise<NativeRun> {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--stack-size=4000', join(APP, 'tools', 'node-script.ts'), ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let killed: string | null = null;
    const timer = setTimeout(() => {
      killed = 'SIGKILL';
      child.kill('SIGKILL');
    }, timeout);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('latin1'), stderr: Buffer.concat(err).toString('latin1'), signal: killed ?? signal });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(stdin);
  });
}

async function runNode(dir: string, path: string): Promise<Result> {
  const t0 = Date.now();
  const text = readFileSync(join(dir, 'test', path), 'utf8');
  const meta = parseMeta(text);
  const early = isEarly(meta);
  const r = await runNodeAsync([early ? 'compile' : 'run'], Buffer.from(programOf(dir, text, meta)), 30_000);
  return { ...verdict(meta, early, r), ms: Date.now() - t0 };
}

/** --walk-check: the test's bytecode dumped, its walk against stack_size (a test that does not compile has nothing to
 * check and passes) */
async function walkCheck(b: QuickJSBuild, dir: string, path: string, work: string, src: string): Promise<Result> {
  const t0 = Date.now();
  const text = readFileSync(join(dir, 'test', path), 'utf8');
  const meta = parseMeta(text);
  const name = path.replace(/[^\w.-]/g, '_');
  const c = await runQjsAsync(b, ['--compile', '-', `${name}.bin`], { dir: work, stdin: Buffer.from(programOf(dir, text, meta)), timeout: 30_000 });
  if (c.code !== 0) return { outcome: 'pass', why: 'does not compile', ms: Date.now() - t0 };
  const d = await runQjsAsync(b, ['--dump', `${name}.bin`], { dir: work, timeout: 30_000 });
  rmSync(join(work, `${name}.bin`), { force: true });
  if (d.code !== 0) return { outcome: 'fail', why: `--dump: exit ${d.code}: ${d.stderr.slice(0, 200)}`, ms: Date.now() - t0 };
  const fns = parseDump(d.stdout);
  const bad = checkWalks(fns, opcodeTable(src));
  return bad.length ? { outcome: 'fail', why: bad.map(x => `${x.fn.name}#${x.fn.id}: ${x.error}`).join('; ').slice(0, 300), ms: Date.now() - t0 } : { outcome: 'pass', why: `${fns.length} functions`, ms: Date.now() - t0 };
}

// ---------------------------------------------------------------- the items
export const ENGINES = ['interp', 'node'] as const;
type Engine = (typeof ENGINES)[number];
/** the engines that are the gate's items (node is a reference column for the baseline only) */
const GATED: Engine[] = ['interp'];

/** every test path that runs, sorted */
export function testPaths(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.js')) {
        const path = relative(join(dir, 'test'), f);
        if (!notRun(parseMeta(readFileSync(f, 'utf8')), path)) out.push(path);
      }
    }
  };
  walk(join(dir, 'test', 'language'));
  return out.sort();
}

// ---------------------------------------------------------------- the summary
/** the reason of a failure in a few words, for counting */
export function reasonOf(why: string): string {
  const uncaughtM = /^uncaught (\w+)/.exec(why);
  if (uncaughtM) return `uncaught ${uncaughtM[1]}`;
  return why.replace(/\d+/g, 'N').slice(0, 80);
}

/** the directory a test is counted under: language/<kind>/<what> */
const groupOf = (path: string): string => path.split('/').slice(0, 3).join('/');

export interface Summary {
  commit: string;
  engines: Record<string, { pass: number; total: number; dirs: Record<string, [number, number]>; reasons: Record<string, number> }>;
}

function summarize(results: Map<string, Result>): Summary {
  const s: Summary = { commit: TEST262_COMMIT, engines: {} };
  for (const [item, r] of results) {
    const [engine, ...rest] = item.split('/');
    const path = rest.join('/');
    const e = (s.engines[engine] ??= { pass: 0, total: 0, dirs: {}, reasons: {} });
    e.total++;
    const d = (e.dirs[groupOf(path)] ??= [0, 0]);
    d[1]++;
    if (r.outcome === 'pass') {
      e.pass++;
      d[0]++;
    } else {
      const why = reasonOf(r.why ?? r.outcome);
      e.reasons[why] = (e.reasons[why] ?? 0) + 1;
    }
  }
  return s;
}

function printSummary(s: Summary): void {
  for (const [engine, e] of Object.entries(s.engines)) {
    process.stderr.write(`\n${engine}: ${e.pass} of ${e.total} pass\n`);
    const kinds = new Map<string, [number, number]>();
    for (const [d, [p, t]] of Object.entries(e.dirs)) {
      const k = d.split('/').slice(0, 2).join('/');
      const x = kinds.get(k) ?? [0, 0];
      kinds.set(k, [x[0] + p, x[1] + t]);
    }
    for (const [k, [p, t]] of [...kinds].sort()) process.stderr.write(`  ${k.padEnd(28)} ${String(p).padStart(6)} / ${String(t).padEnd(6)} ${((100 * p) / t).toFixed(1)}%\n`);
    process.stderr.write(`  the reasons of the failures, counted:\n`);
    for (const [why, n] of Object.entries(e.reasons).sort((a, b) => b[1] - a[1]).slice(0, 30)) process.stderr.write(`    ${String(n).padStart(6)}  ${why}\n`);
  }
}

// ---------------------------------------------------------------- main
async function main(args: string[]): Promise<void> {
  if (args[0] === 'fetch') {
    console.log(fetchTest262({ log: s => console.error(s) }));
    return;
  }
  const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const engines = (opt('--engines')?.split(',') ?? GATED) as Engine[];
  for (const e of engines) if (!(ENGINES as readonly string[]).includes(e)) throw new Error(`no engine ${e}: ${ENGINES.join(', ')}`);
  const dir = fetchTest262({ offline: true });
  const all = testPaths(dir);
  if (args.includes('--list-items')) {
    process.stdout.write(engines.flatMap(e => all.map(p => `${e}/${p}`)).join('\n') + '\n');
    return;
  }
  const valued = ['--engines', '--jobs', '--records', '--summary', '--work'];
  const named = args.filter((a, i) => !a.startsWith('--') && !valued.includes(args[i - 1]));
  const gated = process.env['GATED_ITEMS'];
  const asked = gated && existsSync(gated) ? readFileSync(gated, 'utf8').split('\n').filter(Boolean) : named;
  const items: string[] = [];
  if (!asked.length) for (const e of engines) for (const p of all) items.push(`${e}/${p}`);
  for (const a of asked) {
    const [head, ...rest] = a.split('/');
    const named1 = (ENGINES as readonly string[]).includes(head);
    const es = named1 ? [head as Engine] : engines;
    const path = named1 ? rest.join('/') : a;
    for (const e of es) for (const p of all) if (p === path || p.startsWith(path.endsWith('/') ? path : `${path}/`)) items.push(`${e}/${p}`);
  }
  const records = opt('--records') ?? process.env['GATED_RESULTS'];
  const jobs = Math.max(1, Number(opt('--jobs') ?? 1));
  const work = resolve(opt('--work') ?? join(APP, 'out', 'test262'));
  mkdirSync(work, { recursive: true });
  const walking = args.includes('--walk-check');
  const b = engines.includes('interp') || walking ? buildQuickJS({ log: s => process.stderr.write(s + '\n') }) : null;
  const src = walking ? quickjsProject().src : '';
  const results = new Map<string, Result>();
  const t0 = Date.now();
  const queue = [...items];
  let done = 0;
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [engine, ...rest] = item.split('/');
      const path = rest.join('/');
      const r = walking ? await walkCheck(b!, dir, path, work, src) : engine === 'node' ? await runNode(dir, path) : await runInterp(b!, dir, path);
      results.set(item, r);
      if (records) appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item, key: engine, outcome: r.outcome, ms: r.ms, ...(r.why ? { error: r.why } : {}) }) + '\n');
      if (++done % 2000 === 0) process.stderr.write(`${done} of ${items.length} (${Math.round((Date.now() - t0) / 1000)} s)\n`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  process.stderr.write(`${items.length} items in ${Math.round((Date.now() - t0) / 1000)} s\n`);
  const s = summarize(results);
  printSummary(s);
  const out = opt('--summary');
  if (out) writeFileSync(out, JSON.stringify(s, null, 1) + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
