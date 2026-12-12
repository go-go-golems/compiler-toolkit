// test262.ts — test262's language tests through our own front end (CTK-JS-019 design-doc/01 §5): the conformance
// measure of apps/js, reported and not gated, except that the count passed must not fall.
//
//   node --conditions=ctk-source tools/test262.ts fetch            the pinned test262 into the third-party directory
//   node --conditions=ctk-source tools/test262.ts --list-items     the items, one per line: `<engine>/<test path>`
//   node --conditions=ctk-source tools/test262.ts [item | dir …] [--engines ign,native] [--jobs N] [--records FILE]
//                                                 [--summary FILE.json] [--work DIR] [--native-every N]
//
// Data: test262 at TEST262_COMMIT (test262-pin.ts): harness/, test/language/ and LICENSE of that commit, by a shallow
// sparse git fetch, checked against TEST262_SHA256 (contentDigest), in <third party>/test262-<first 12 of the commit>;
// never in the repository.
//
// What runs: test/language/**, less the tests flagged `module` (no modules) or `async` (no event loop), and the
// fixtures (`_FIXTURE`). A test is the harness (assert.js, sta.js, its `includes`) and its text, in sloppy mode, or
// strict (`"use strict";` first) when flagged `onlyStrict`, or its text alone when `raw`. It passes when:
//   - `negative: {phase: parse}` (or early): our front end refuses the text with a SyntaxError;
//   - `negative: {phase: runtime, type: T}`: the program ends with an uncaught exception of type T;
//   - otherwise: the program ends without an uncaught exception.
// Engines: `ign` (the interpreter, in a worker process: the host's library; this measures the front end) and `native`
// (compiled whole: the front end, the compiler and the runtime). A whole compile takes 20 s and more (the runtime is
// part of every program), so native runs a sample, every NATIVE_EVERY-th test by path (`--native-every 1`: all), and
// the sampled tests of a kind (language/expressions, …) that pass on ign are compiled together, in batches of BATCH,
// each test a function of one program that
// prints its outcome; a batch that does not compile is split in halves, and one that stops part way runs again without
// the test it stopped in. A test that fails on ign fails on native with ign's reason.
//
// Items: `ign/<path>` and `native/<path>` (path under test/, e.g. language/expressions/addition/S11.6.1_A1.js), record
// keys `ign` and `native`. $GATED_ITEMS names a file of items (the gate's contract), $GATED_RESULTS the records file;
// arguments may also name directories (`language/statements/for-of`), which stand for every item under them. It exits
// 0 when every item ran to a verdict, whatever the verdicts; a summary (pass counts per directory, and the reasons of
// the failures, counted) goes to stderr, and as JSON to --summary.

import { spawn, execFileSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostRuntime, NO_NATIVE, compileWhole, isInternal, runWhole, thirdParty, translate } from '../src/index.ts';
import { FrontEndError, compileSource } from '../src/front/generate.ts';
import { TEST262_COMMIT, TEST262_DIR, TEST262_SHA256 } from './test262-pin.ts';

export const test262Dir = (): string => join(thirdParty(), TEST262_DIR);
export { TEST262_COMMIT, TEST262_SHA256 };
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

/**
 * test262 in place: its directory. When it is not there (and not offline): the pinned commit fetched with git, shallow
 * and sparse (harness/, test/language/, LICENSE; GitHub's generated archive of the whole repository is slow to
 * serve), checked against TEST262_SHA256, its .git removed, renamed into place. Nothing it holds is run but the tests,
 * by this runner.
 */
export function fetchTest262(opts: { offline?: boolean; log?: (s: string) => void } = {}): string {
  const dir = test262Dir();
  if (existsSync(join(dir, 'harness', 'assert.js')) && existsSync(join(dir, 'test', 'language'))) return dir;
  if (opts.offline) throw new Error(`test262 is not in ${dir} (offline): run node tools/test262.ts fetch`);
  mkdirSync(thirdParty(), { recursive: true });
  // fetched into a new directory, renamed into place: two fetches at once both succeed
  const tmp = `${dir}.${process.pid}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const git = (...a: string[]): void => void execFileSync('git', ['-C', tmp, '-c', 'advice.detachedHead=false', ...a], { stdio: ['ignore', 'ignore', 'inherit'] });
  // the network steps again on a failure (GitHub ends a transfer now and then: `curl 92 … early EOF`, gate r4306);
  // git keeps what it has, so a retry continues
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
    // the checkout fetches the blobs of the sparse paths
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

/** the frontmatter's fields this runner reads (YAML, in the forms test262 uses: `[a, b]` lists, `- a` lists, the
 * negative mapping) */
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
export function programOf(dir: string, path: string, text: string, meta: Meta): string {
  if (meta.flags.includes('raw')) return text;
  const strict = meta.flags.includes('onlyStrict') ? '"use strict";\n' : '';
  return strict + ['assert.js', 'sta.js', ...meta.includes].map(h => harness(dir, h)).join('\n') + '\n' + text;
}

export interface Result {
  outcome: 'pass' | 'fail' | 'error';
  why?: string;
  ms: number;
}

/** what an uncaught exception was: its constructor's name */
const errorName = (e: unknown): string => {
  try {
    const c = (e as { constructor?: { name?: unknown } })?.constructor?.name;
    return typeof c === 'string' ? c : typeof e;
  } catch {
    return typeof e;
  }
};

/** the reason of a failure in a few words, for counting (a refused construct, an error's type) */
export function reasonOf(why: string): string {
  const left = /not compiled: (.*?)(?: \(at \d+\))?\)/.exec(why);
  if (left) return `refused: ${left[1]}`;
  const refused = /refused: (.*?)(?: \(at \d+\))?$/.exec(why);
  if (refused) return `refused: ${refused[1].replace(/the runtime function %\w+/, 'a runtime function')}`;
  const uncaught = /^uncaught (\w+)/.exec(why);
  if (uncaught) return `uncaught ${uncaught[1]}`;
  return why.replace(/\d+/g, 'N').slice(0, 80);
}

/** one test on ign (in this process): its outcome */
export function runIgn(dir: string, path: string): Result {
  const t0 = Date.now();
  const done = (outcome: Result['outcome'], why?: string): Result => ({ outcome, why, ms: Date.now() - t0 });
  const text = readFileSync(join(dir, 'test', path), 'utf8');
  const meta = parseMeta(text);
  const negative = meta.negative;
  const early = negative && (negative.phase === 'parse' || negative.phase === 'early');
  let program;
  try {
    const r = compileSource(programOf(dir, path, text, meta), { script: true });
    program = r.program;
    // a function the test needs that the front end refused: the test fails with why, when it is called
    if (r.refused.length && early) return done('fail', `expected a ${negative!.type} at parse time; the front end refused: ${r.refused[0].error.what}`);
  } catch (e) {
    if (early) return e instanceof SyntaxError ? done('pass') : done('fail', `expected a SyntaxError, the front end threw ${String(e)}`);
    if (e instanceof SyntaxError) return done('fail', `a SyntaxError from the parser: ${e.message}`);
    if (e instanceof FrontEndError) return done('fail', `refused: ${e.what}`);
    return done('error', String((e as Error)?.stack ?? e).split('\n').slice(0, 2).join(' | '));
  }
  if (early) return done('fail', `expected a ${negative!.type} at parse time, it compiled`);
  try {
    const { module, skipped } = translate(program);
    if (skipped.length && module.fns.every(f => f.name !== 'main')) return done('fail', `not translated: ${skipped[0].error.message}`);
    const rt = new HostRuntime(module);
    const write = process.stdout.write;
    process.stdout.write = (() => true) as typeof process.stdout.write;
    try {
      rt.main();
    } finally {
      process.stdout.write = write;
    }
  } catch (e) {
    if (isInternal(e)) {
      const refused = /function (\S+) has no IR/.test(String(e)) ? `refused: a function the test calls was left out` : `the interpreter stopped: ${String(e).split('\n')[0].slice(0, 200)}`;
      return done('fail', refused);
    }
    if (negative?.phase === 'runtime' && errorName(e) === negative.type) return done('pass');
    let s: string;
    try {
      s = String(e);
    } catch {
      s = errorName(e);
    }
    return done('fail', `uncaught ${errorName(e)}: ${s.slice(0, 200)}`);
  }
  if (negative) return done('fail', `expected a ${negative.type} at ${negative.phase} time, it ran to its end`);
  return done('pass');
}

// ---------------------------------------------------------------- native: batches of tests in one program
const MARK = 'T262>';

/** a batch's program: the harness once (its includes the union of the tests'), each test a function, each called in
 * turn with its outcome printed */
export function batchProgram(dir: string, paths: string[], strict: boolean): string {
  const metas = paths.map(p => parseMeta(readFileSync(join(dir, 'test', p), 'utf8')));
  const includes = [...new Set(metas.flatMap(m => m.includes))];
  const parts = [strict ? '"use strict";' : '', ...['assert.js', 'sta.js', ...includes].map(h => harness(dir, h))];
  paths.forEach((p, i) => {
    const text = readFileSync(join(dir, 'test', p), 'utf8');
    const neg = metas[i].negative?.phase === 'runtime' ? JSON.stringify(metas[i].negative!.type) : 'null';
    parts.push(`function __t262_${i}() {\n${text}\n}`);
    parts.push(`try { __t262_${i}(); console.log(${JSON.stringify(`${MARK}${i} `)} + (${neg} === null ? 'pass' : 'fail ran to its end')); } catch (e) { var __n = e && e.constructor && e.constructor.name; console.log(${JSON.stringify(`${MARK}${i} `)} + (${neg} !== null && __n === ${neg} ? 'pass' : 'fail uncaught ' + __n + ': ' + String(e).slice(0, 200))); }`);
  });
  return parts.join('\n');
}

/** a batch on native: an outcome for each test (a batch that does not compile is split, one that stops runs again
 * without the test it stopped in) */
export function runNativeBatch(dir: string, paths: string[], strict: boolean, out: Map<string, Result>): void {
  if (!paths.length) return;
  const t0 = Date.now();
  let p: ReturnType<typeof compileWhole>;
  try {
    const { program, refused } = compileSource(batchProgram(dir, paths, strict));
    if (refused.length && paths.length > 1) throw new Error('split');
    const { module, skipped } = translate(program);
    if (skipped.length && paths.length > 1) throw new Error('split');
    p = compileWhole(module);
    if (p.rejected.size && paths.length > 1) throw new Error('split');
    if (p.rejected.size) {
      const [fn, why] = [...p.rejected][0];
      out.set(paths[0], { outcome: 'fail', why: `not compiled whole: ${fn}: ${why.slice(0, 160)}`, ms: Date.now() - t0 });
      return;
    }
  } catch (e) {
    if (paths.length > 1) {
      const h = paths.length >> 1;
      runNativeBatch(dir, paths.slice(0, h), strict, out);
      runNativeBatch(dir, paths.slice(h), strict, out);
      return;
    }
    out.set(paths[0], { outcome: 'fail', why: `does not compile: ${String(e).split('\n')[0].slice(0, 200)}`, ms: Date.now() - t0 });
    return;
  }
  const r = runWhole(p, 'native', { timeout: 60_000 + 2000 * paths.length });
  const ms = Math.round((Date.now() - t0) / paths.length);
  const seen = new Set<number>();
  for (const line of r.stdout.split('\n')) {
    const m = new RegExp(`^${MARK}(\\d+) (pass|fail)(?: (.*))?$`).exec(line);
    if (!m) continue;
    const i = Number(m[1]);
    seen.add(i);
    out.set(paths[i], m[2] === 'pass' ? { outcome: 'pass', ms } : { outcome: 'fail', why: m[3], ms });
  }
  // the program stopped in the first test with no outcome: that test fails, the rest run again
  const first = paths.findIndex((_, i) => !seen.has(i));
  if (first < 0) return;
  out.set(paths[first], { outcome: 'fail', why: `the program stopped (exit ${r.code}): ${r.stderr.split('\n').filter(Boolean)[0]?.slice(0, 200) ?? ''}`, ms });
  runNativeBatch(dir, paths.slice(first + 1).filter((_, i) => !seen.has(first + 1 + i)), strict, out);
}

// ---------------------------------------------------------------- the items
export const ENGINES = ['ign', 'native'] as const;
type Engine = (typeof ENGINES)[number];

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

// ---------------------------------------------------------------- workers
/**
 * The host's built-in objects as they are: ign's interpreter runs a test on this process's own objects, so a test that
 * changes them (a global it assigns, `Array.prototype[Symbol.iterator] = …`) would change the tests after it and this
 * runner itself. The worker compares the snapshot after each test and, when anything changed, ends after that test;
 * its parent starts a new one for the rest.
 */
const keysOf = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor;
const extensible = Object.isExtensible;
const ARRAY_ITERATOR = Object.getPrototypeOf([][Symbol.iterator]());
const SNAPSHOT_OF: object[] = [globalThis, Object, Object.prototype, Function, Function.prototype, Array, Array.prototype, ARRAY_ITERATOR, String, String.prototype, Number, Number.prototype, Boolean.prototype, Symbol, Symbol.prototype, Error, Error.prototype, TypeError.prototype, Math, JSON, Reflect, RegExp, RegExp.prototype, Map.prototype, Set.prototype, Promise, Promise.prototype, Date.prototype];
/** each object: its extensibility, then per own property its key and descriptor's six fields, in a flat array (made
 * and compared with index loops only: a test may have replaced the methods of arrays and maps) */
type Snapshot = unknown[][];
function snapshot(): Snapshot {
  const out: Snapshot = [];
  for (let i = 0; i < SNAPSHOT_OF.length; i++) {
    const o = SNAPSHOT_OF[i];
    const row: unknown[] = [extensible(o)];
    const keys = keysOf(o);
    for (let j = 0; j < keys.length; j++) {
      const k = keys[j];
      // node adds its fetch's dispatcher to the global object when it first needs it (Symbol(undici.globalDispatcher.1))
      if (typeof k === 'symbol' && String(k).startsWith('Symbol(undici.')) continue;
      const d = describe(o, k)!;
      row[row.length] = k;
      row[row.length] = d.value;
      row[row.length] = d.get;
      row[row.length] = d.set;
      row[row.length] = d.writable;
      row[row.length] = d.enumerable;
      row[row.length] = d.configurable;
    }
    out[i] = row;
  }
  return out;
}
function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i].length !== b[i].length) return false;
    for (let j = 0; j < a[i].length; j++) if (!Object.is(a[i][j], b[i][j])) return false;
  }
  return true;
}
/** whether the host's objects are still as they were (false also when comparing them fails) */
function unchanged(clean: Snapshot): boolean {
  try {
    return sameSnapshot(clean, snapshot());
  } catch {
    return false;
  }
}

/** a worker process: tests on ign, or native batches, from its parent, one message at a time; it ends after a test
 * that changed the host's built-in objects (`polluted`), with the outcomes so far */
function worker(): void {
  const dir = fetchTest262({ offline: true });
  const send = process.send!.bind(process);
  const clean = snapshot();
  process.on('message', (msg: { id: number; engine: Engine; paths: string[]; strict: boolean }) => {
    const results = new Map<string, Result>();
    let polluted = false;
    if (msg.engine === 'ign') {
      for (const p of msg.paths) {
        let r: Result;
        try {
          r = runIgn(dir, p);
        } catch (e) {
          r = { outcome: 'fail', why: `the harness: ${String(e).split('\n')[0].slice(0, 200)}`, ms: 0 };
        }
        results.set(p, r);
        if (!unchanged(clean)) {
          polluted = true;
          break;
        }
      }
    } else runNativeBatch(dir, msg.paths, msg.strict, results);
    send({ id: msg.id, results: [...results], polluted });
    if (polluted) setImmediate(() => process.exit(0));
  });
}

interface Task {
  engine: Engine;
  paths: string[];
  strict: boolean;
}

/** run the tasks on `jobs` worker processes; a task that takes longer than its time limit fails its tests */
async function runTasks(tasks: Task[], jobs: number, limit: (t: Task) => number, onResult: (engine: Engine, path: string, r: Result) => void): Promise<void> {
  const queue = [...tasks];
  let next = 0;
  const spawnWorker = (): ChildProcess => spawn(process.execPath, [...process.execArgv, '--stack-size=4000', fileURLToPath(import.meta.url), '--worker'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const one = async (): Promise<void> => {
    let w = spawnWorker();
    for (let t = queue.shift(); t; t = queue.shift()) {
      const id = next++;
      const task = t;
      const got = await new Promise<Map<string, Result> | null>(resolve => {
        const timer = setTimeout(() => resolve(null), limit(task));
        const onMsg = (m: { id: number; results: [string, Result][]; polluted: boolean }) => {
          if (m.id !== id) return;
          clearTimeout(timer);
          w.off('message', onMsg);
          w.off('exit', onExit);
          if (m.polluted) {
            w = spawnWorker();
            const rest = task.paths.filter(p => !m.results.some(([q]) => q === p));
            if (rest.length) queue.unshift({ ...task, paths: rest });
          }
          resolve(new Map(m.results));
        };
        const onExit = () => {
          clearTimeout(timer);
          w.off('message', onMsg);
          resolve(null);
        };
        w.on('message', onMsg);
        w.once('exit', onExit);
        w.send({ id, engine: task.engine, paths: task.paths, strict: task.strict });
      });
      if (got) {
        for (const p of task.paths) {
          const r = got.get(p);
          if (r) onResult(task.engine, p, r);
        }
        continue;
      }
      // a time limit or a crash: kill the worker; a single test fails, a group runs again one test at a time
      w.kill('SIGKILL');
      w = spawnWorker();
      if (task.paths.length === 1) onResult(task.engine, task.paths[0], { outcome: 'fail', why: `timeout or crash (over ${Math.round(limit(task) / 1000)} s)`, ms: limit(task) });
      else for (const p of task.paths) queue.unshift({ ...task, paths: [p] });
    }
    w.kill();
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, one));
}

// ---------------------------------------------------------------- the summary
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
    for (const [why, n] of Object.entries(e.reasons).sort((a, b) => b[1] - a[1]).slice(0, 40)) process.stderr.write(`    ${String(n).padStart(6)}  ${why}\n`);
  }
}

// ---------------------------------------------------------------- main
async function main(args: string[]): Promise<void> {
  if (args[0] === '--worker') return worker();
  if (args[0] === 'fetch') {
    console.log(fetchTest262({ log: s => console.error(s) }));
    return;
  }
  const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const engines = (opt('--engines')?.split(',') ?? [...ENGINES]).filter(e => e !== 'native' || !NO_NATIVE) as Engine[];
  const dir = fetchTest262({ offline: true });
  const all = testPaths(dir);
  // native runs a sample: every n-th test (a compile of the whole program, its runtime included, takes 20 s and more;
  // all of them would take hours of CPU); --native-every 1 runs every test
  const every = Math.max(1, Number(opt('--native-every') ?? NATIVE_EVERY));
  const sampled = new Set(all.filter((_, i) => i % every === 0));
  const on = (e: Engine, p: string): boolean => e !== 'native' || sampled.has(p);
  if (args.includes('--list-items')) {
    process.stdout.write(engines.flatMap(e => all.filter(p => on(e, p)).map(p => `${e}/${p}`)).join('\n') + '\n');
    return;
  }
  const named = args.filter((a, i) => !a.startsWith('--') && !['--engines', '--jobs', '--records', '--summary', '--work', '--native-every'].includes(args[i - 1]));
  const gated = process.env['GATED_ITEMS'];
  const asked = gated && existsSync(gated) ? readFileSync(gated, 'utf8').split('\n').filter(Boolean) : named;
  // an item, a test path (both engines), or a directory (every test under it)
  const items = new Set<string>();
  if (!asked.length) for (const e of engines) for (const p of all) if (on(e, p)) items.add(`${e}/${p}`);
  for (const a of asked) {
    const [head, ...rest] = a.split('/');
    const e = (ENGINES as readonly string[]).includes(head) ? [head as Engine] : engines;
    const path = (ENGINES as readonly string[]).includes(head) ? rest.join('/') : a;
    // a test named runs; a directory's tests on native are its sample
    for (const en of e) for (const p of all) if (p === path || (p.startsWith(path.endsWith('/') ? path : `${path}/`) && on(en, p))) items.add(`${en}/${p}`);
  }
  const records = opt('--records') ?? process.env['GATED_RESULTS'];
  const jobs = Number(opt('--jobs') ?? 1);
  const results = new Map<string, Result>();
  const record = (engine: Engine, path: string, r: Result): void => {
    const item = `${engine}/${path}`;
    results.set(item, r);
    if (records) appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item, key: engine, outcome: r.outcome, ms: r.ms, ...(r.why ? { error: r.why } : {}) }) + '\n');
  };
  const t0 = Date.now();
  // ign: every asked test, in groups of 20
  const ignPaths = [...items].filter(i => i.startsWith('ign/')).map(i => i.slice(4));
  const nativePaths = [...items].filter(i => i.startsWith('native/')).map(i => i.slice(7));
  // native needs ign's verdict: the tests asked on native run on ign too
  const ignNeeded = [...new Set([...ignPaths, ...nativePaths])];
  const ign = new Map<string, Result>();
  const groups: Task[] = [];
  for (let i = 0; i < ignNeeded.length; i += 20) groups.push({ engine: 'ign', paths: ignNeeded.slice(i, i + 20), strict: false });
  await runTasks(groups, jobs, t => 10_000 * t.paths.length, (_, p, r) => {
    ign.set(p, r);
    if (ignPaths.includes(p) || items.has(`ign/${p}`)) record('ign', p, r);
  });
  process.stderr.write(`ign: ${ignNeeded.length} tests in ${Math.round((Date.now() - t0) / 1000)} s\n`);
  if (nativePaths.length) {
    const t1 = Date.now();
    const batches: Task[] = [];
    // the tests that pass on ign, by directory and strictness, in batches; the others fail with ign's reason
    const byGroup = new Map<string, string[]>();
    for (const p of nativePaths) {
      const r = ign.get(p)!;
      if (r.outcome !== 'pass') {
        record('native', p, { outcome: 'fail', why: `fails on ign: ${r.why ?? r.outcome}`, ms: 0 });
        continue;
      }
      const meta = parseMeta(readFileSync(join(dir, 'test', p), 'utf8'));
      // raw tests and parse-time negatives are compiled alone (a raw test has no harness; a negative one does not run)
      const alone = meta.flags.includes('raw') || meta.negative?.phase === 'parse' || meta.negative?.phase === 'early';
      if (meta.negative?.phase === 'parse' || meta.negative?.phase === 'early') {
        record('native', p, { outcome: 'pass', why: undefined, ms: 0 });
        continue;
      }
      // batched by kind (language/expressions, …) and strictness: each test is a function of its own in the program
      const key = alone ? `alone:${p}` : `${p.split('/').slice(0, 2).join('/')}:${meta.flags.includes('onlyStrict') ? 'strict' : 'sloppy'}`;
      byGroup.set(key, [...(byGroup.get(key) ?? []), p]);
    }
    for (const [key, ps] of byGroup) for (let i = 0; i < ps.length; i += BATCH) batches.push({ engine: 'native', paths: ps.slice(i, i + BATCH), strict: key.endsWith(':strict') });
    await runTasks(batches, jobs, t => 600_000 + 10_000 * t.paths.length, record);
    process.stderr.write(`native: ${nativePaths.length} tests in ${Math.round((Date.now() - t1) / 1000)} s\n`);
  }
  const s = summarize(results);
  printSummary(s);
  const out = opt('--summary');
  if (out) writeFileSync(out, JSON.stringify(s, null, 1) + '\n');
}

/** tests per native program */
export const BATCH = 40;
/** native runs every NATIVE_EVERY-th test (sorted by path) by default */
export const NATIVE_EVERY = 8;

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
