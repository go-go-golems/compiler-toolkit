// node-tests.ts — a workspace's node:test files as the gate's items: one item per test file and checks mode
// (`checks-on/test/opt.test.ts`), so that a workspace's tests run as an elastic job (CTK-JS-010; docs/user-guide.md
// §3.1). Run in the workspace's directory:
//
//   node <gate>/node-tests.ts --list-items        the items, one per line, and runs nothing (the suite's lister)
//   node <gate>/node-tests.ts [--jobs N]           runs the items GATED_ITEMS names (all of them without it)
//   --script NAME                                  the package.json script that says what to run (default `test`)
//
// What to run is read from the workspace's own `npm test` script, so the gate runs the files, the node flags and the
// checks modes a person gets by hand, and there is one place that says them. The script is a chain of `&&` parts of
// two forms, and anything else is an error naming the part:
//
//   npm run check                                                  the type-check: the gate's typecheck/<ws> suite
//   [TK_CHECKS=1] node <flags> --test [--test-concurrency=…] <globs>   one checks mode's run of the files
//
// The mode is the one reporter.ts gives the run (checksMode: TK_CHECKS), `checks-off` or `checks-on`; a mode appears
// once. Each run of the items of one mode is `node <flags> --test --test-concurrency=N <files>` with the gate's
// reporter beside the spec reporter, so each file's counts reach GATED_RESULTS as one `ctk-records/2` line keyed by its
// mode (reporter.ts). Under the gate (GATED_RESULTS set) it exits 0 when every item it ran has its line, whatever the
// counts say: the records carry a failing test, and a file that reported nothing is the job's `did not report`. By
// hand it exits with node's status.

import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checksMode } from './reporter.ts';

export type Mode = 'checks-off' | 'checks-on';

/** one checks mode's run of a workspace's test files, as its test script says it */
export interface TestRun {
  mode: Mode;
  /** the environment the script sets for it (`TK_CHECKS=1`) */
  env: Record<string, string>;
  /** node's flags, before `--test` (`--conditions=ctk-source`, `--stack-size=4000`) */
  node: string[];
  /** the file patterns, relative to the workspace */
  globs: string[];
}

export interface TestScript {
  /** it type-checks first (`npm run check`) */
  check: boolean;
  runs: TestRun[];
}

/** the parts of a test script, read; throws naming the part it cannot read */
export function parseTestScript(script: string, name = 'test'): TestScript {
  const out: TestScript = { check: false, runs: [] };
  const fail = (part: string, why: string): never => {
    throw new Error(`the ${name} script: cannot read \`${part}\`: ${why} (tools/gate/node-tests.ts reads \`npm run check\` and \`[VAR=value] node <flags> --test <globs>\`, joined by &&)`);
  };
  for (const raw of script.split('&&')) {
    const part = raw.trim();
    if (!part) fail(script, 'an empty part');
    if (/[|;<>`'"()]/.test(part.replace(/\$\{CTK_TEST_JOBS:\+--test-concurrency=\$CTK_TEST_JOBS\}/g, ''))) fail(part, 'a shell construct');
    const words = part.split(/\s+/);
    if (words.join(' ') === 'npm run check') {
      out.check = true;
      continue;
    }
    const env: Record<string, string> = {};
    let i = 0;
    for (; i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!); i++) {
      const w = words[i]!;
      env[w.slice(0, w.indexOf('='))] = w.slice(w.indexOf('=') + 1);
    }
    if (words[i] !== 'node') fail(part, 'not `npm run check` nor a run of node');
    const node: string[] = [];
    const globs: string[] = [];
    let test = false;
    for (const w of words.slice(i + 1)) {
      // the concurrency is the runner's (--jobs): the gate's batches run one file each
      if (w === '${CTK_TEST_JOBS:+--test-concurrency=$CTK_TEST_JOBS}' || w.startsWith('--test-concurrency')) continue;
      if (w === '--test') test = true;
      else if (w.startsWith('--test-reporter')) fail(part, 'a reporter of its own: the runner adds the gate\'s');
      else if (w.startsWith('-')) {
        if (test) fail(part, `a flag after --test (${w})`);
        node.push(w);
      } else if (!test) fail(part, `an argument before --test (${w})`);
      else if (w.includes('$')) fail(part, `a variable in a file pattern (${w})`);
      else globs.push(w);
    }
    if (!test) fail(part, 'no --test');
    if (!globs.length) fail(part, 'no test files');
    const mode = checksMode(env);
    if (out.runs.some(r => r.mode === mode)) fail(part, `a second run with ${mode}`);
    out.runs.push({ mode, env, node, globs });
  }
  if (!out.runs.length) fail(script, 'no run of the tests');
  return out;
}

/** a workspace's test script, read from its package.json */
export function testScript(dir: string, name = 'test'): TestScript {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
  const script = pkg.scripts?.[name];
  if (!script) throw new Error(`${join(dir, 'package.json')} has no ${name} script`);
  return parseTestScript(script, name);
}

/** the files of a run's patterns, relative to the workspace, sorted; a pattern that matches nothing is an error, as
 * it is to node --test */
export function filesOf(run: TestRun, dir: string): string[] {
  const files = new Set<string>();
  for (const g of run.globs) {
    const got = g.includes('*') || g.includes('?') || g.includes('[') ? globSync(g, { cwd: dir }) : existsSync(join(dir, g)) ? [g] : [];
    if (!got.length) throw new Error(`${run.mode}: ${g} matches no file in ${dir}`);
    for (const f of got) files.add(f);
  }
  return [...files].sort();
}

/** the items of a workspace's tests: `<mode>/<file>`, its runs in the script's order, each run's files sorted */
export function listTestItems(dir: string, name = 'test'): string[] {
  return testScript(dir, name).runs.flatMap(r => filesOf(r, dir).map(f => `${r.mode}/${f}`));
}

/** an item's mode and file */
export function splitItem(item: string): { mode: Mode; file: string } {
  const k = item.indexOf('/');
  const mode = item.slice(0, k);
  if (k < 0 || (mode !== 'checks-off' && mode !== 'checks-on')) throw new Error(`${item}: not an item of node-tests.ts (<checks-off|checks-on>/<file>)`);
  return { mode, file: item.slice(k + 1) };
}

const REPORTER = join(dirname(fileURLToPath(import.meta.url)), 'reporter.ts');

/** the items' runs: one node --test per mode with its files, in the order the items come */
export function commands(script: TestScript, items: string[], jobs: number): { mode: Mode; argv: string[]; env: Record<string, string>; items: string[] }[] {
  const byMode = new Map<Mode, string[]>();
  for (const it of items) {
    const { mode } = splitItem(it);
    if (!script.runs.some(r => r.mode === mode)) throw new Error(`${it}: the script has no ${mode} run`);
    byMode.set(mode, [...(byMode.get(mode) ?? []), it]);
  }
  return [...byMode].map(([mode, its]) => {
    const r = script.runs.find(x => x.mode === mode)!;
    const files = its.map(it => splitItem(it).file);
    const argv = [...r.node, '--test', `--test-concurrency=${jobs}`, '--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${REPORTER}`, '--test-reporter-destination=stderr', ...files];
    return { mode, argv, env: r.env, items: its };
  });
}

function reported(results: string): Set<string> {
  const out = new Set<string>();
  if (!existsSync(results)) return out;
  for (const l of readFileSync(results, 'utf8').split('\n'))
    try {
      const it = (JSON.parse(l) as { item?: unknown }).item;
      if (typeof it === 'string') out.add(it);
    } catch {
      // a line cut short, or not a record: the job's reader judges it
    }
  return out;
}

async function main(argv: string[]): Promise<number> {
  const at = (flag: string) => argv.indexOf(flag);
  const script = at('--script') >= 0 ? argv[at('--script') + 1]! : 'test';
  const dir = process.cwd();
  if (argv.includes('--list-items')) {
    for (const it of listTestItems(dir, script)) console.log(it);
    return 0;
  }
  const jobs = at('--jobs') >= 0 ? Number(argv[at('--jobs') + 1]) : 1;
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error(`--jobs ${argv[at('--jobs') + 1]}: not a positive integer`);
  const parsed = testScript(dir, script);
  const f = process.env['GATED_ITEMS'];
  const items = f && existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : listTestItems(dir, script);
  const results = process.env['GATED_RESULTS'];
  // NODE_OPTIONS' reporters are not this run's (a job's, a parent node --test's)
  const inherited = (process.env['NODE_OPTIONS'] ?? '').split(/\s+/).filter(o => o && !o.startsWith('--test-reporter'));
  let status = 0;
  for (const c of commands(parsed, items, jobs)) {
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: inherited.join(' '), ...c.env };
    if (c.mode === 'checks-off' && checksMode(env) !== 'checks-off') delete env['TK_CHECKS'];
    delete env['NODE_TEST_CONTEXT'];
    console.log(`node-tests: ${c.mode}: node ${c.argv.filter(a => !a.startsWith('--test-reporter')).join(' ')}`);
    const r = spawnSync(process.execPath, c.argv, { cwd: dir, env, stdio: 'inherit' });
    if (r.error) throw r.error;
    if (r.status !== 0) status = r.status ?? 1;
  }
  if (!results) return status;
  const got = reported(results);
  const missing = items.filter(it => !got.has(it));
  if (missing.length) console.error(`node-tests: no record for ${missing.join(', ')}`);
  return missing.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2)).then(
    // Gate reads the manifest from a pipe. A forced exit can discard its
    // buffered suffix while reporting success to the planner.
    c => { process.exitCode = c; },
    e => {
      console.error(`node-tests: ${(e as Error).message}`);
      process.exitCode = 2;
    },
  );
