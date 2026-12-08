// prepare.ts — getting a tree ready to run suites in: node_modules for its lockfile (from the host's cache, or npm ci),
// and the line of a log that says what went wrong. The gate's agent (agent.ts) and gated's jobs (job.ts) share them.

import { closeSync, cpSync, existsSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { spawnGroup, tailOf } from './proc.ts';

/** the line of a log that says what went wrong: the last that looks like an error, else the last */
export function errorLine(log: string): string {
  const lines = tailOf(log, 40);
  return [...lines].reverse().find(l => /\b\w*Error\b|error:|ERR_/.test(l))?.trim() ?? lines.at(-1) ?? '(empty log)';
}

/** what a line of a runner's output looks like when it says what went wrong first: a TypeScript diagnostic, an
 * exception (`TypeError: …`, `Error [ERR_MODULE_NOT_FOUND]: …`), a compiler's or a tool's `error:`, V8's `FATAL
 * ERROR`, a crash the shell reports */
const FIRST_ERROR = /\berror TS\d+:|^\s*(?:Uncaught )?(?:[A-Z]\w*)?Error\b(?: \[[A-Z_]+\])?:|\berror:|^\s*FATAL ERROR\b|Segmentation fault|core dumped|out of memory/i;
/** lines that are not the runner's: the gate's own (job.ts writes them with `#gate `) and npm's epilogue, which says
 * only that the script failed */
const NOT_THE_RUNNERS = /^#gate |^npm (?:error|ERR!|warn)\b/;

/** the first line of a runner's output that says what went wrong (CTK-035): the log from byte `from` (where the runner's
 * output starts; what came before is the job's setup), at most its first MiB, trimmed to 300 characters; null when no
 * line looks like an error. For a job that died before it reported, this is the cause: the type error before the
 * first test, the exception at import. (`errorLine` takes the last such line, which for `npm test` is npm's epilogue.) */
export function firstErrorLine(log: string, from = 0): string | null {
  let text: string;
  try {
    const size = statSync(log).size;
    const len = Math.max(0, Math.min(size - from, 1 << 20));
    const buf = Buffer.alloc(len);
    const fd = openSync(log, 'r');
    try {
      readSync(fd, buf, 0, len, from);
    } finally {
      closeSync(fd);
    }
    text = buf.toString('utf8');
  } catch {
    return null;
  }
  for (const l of text.split('\n')) if (!NOT_THE_RUNNERS.test(l) && FIRST_ERROR.test(l)) return l.trim().slice(0, 300);
  return null;
}

/** the workspaces of the repository at `tree` (directories), from its package.json */
function workspaces(tree: string): { dir: string; name: string }[] {
  const pkg = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8')) as { workspaces?: string[] };
  const out: { dir: string; name: string }[] = [];
  for (const w of pkg.workspaces ?? []) {
    const dirs = w.endsWith('/*') ? readdirSync(join(tree, w.slice(0, -2))).map(d => `${w.slice(0, -2)}/${d}`) : [w];
    for (const d of dirs) {
      const f = join(tree, d, 'package.json');
      if (existsSync(f)) out.push({ dir: d, name: (JSON.parse(readFileSync(f, 'utf8')) as { name: string }).name });
    }
  }
  return out;
}

/** node_modules usable for this lockfile: every workspace linked, and npm's own record of it matching the lockfile */
export function checkNodeModules(tree: string): string | null {
  const nm = join(tree, 'node_modules');
  if (!existsSync(nm)) return `node_modules is missing in ${tree}: run \`npm ci\` there`;
  for (const w of workspaces(tree)) if (!existsSync(join(nm, w.name))) return `node_modules lacks the workspace ${w.name} (${w.dir}): run \`npm ci\` in ${tree}`;
  const hidden = join(nm, '.package-lock.json');
  if (!existsSync(hidden)) return `node_modules in ${tree} was not made by npm ci (no .package-lock.json): run \`npm ci\``;
  type Entries = Record<string, { version?: string; optional?: boolean }>;
  const want = (JSON.parse(readFileSync(join(tree, 'package-lock.json'), 'utf8')) as { packages: Entries }).packages;
  const have = (JSON.parse(readFileSync(hidden, 'utf8')) as { packages: Entries }).packages;
  // every package the lockfile installs on any platform (optional ones are other platforms' builds), at its version
  const stale = Object.entries(want)
    .filter(([k, v]) => k.startsWith('node_modules/') && !v.optional && (!have[k] || have[k]!.version !== v.version))
    .map(([k, v]) => `${k.slice(13)}${have[k] ? ` ${have[k]!.version} (the lockfile has ${v.version})` : ' missing'}`);
  if (stale.length) return `node_modules in ${tree} does not match package-lock.json (${stale.slice(0, 3).join(', ')}${stale.length > 3 ? ', …' : ''}): run \`npm ci\``;
  return null;
}

/** node_modules for the copy at `tree`: a copy of the host's cached one for this lockfile (its sha256, the platform
 * and node's major version), else `npm ci`, whose result fills the cache; what it did, or throws */
export async function provision(tree: string, root: string, env: NodeJS.ProcessEnv, log: string): Promise<string> {
  const lock = readFileSync(join(tree, 'package-lock.json'));
  const key = `${createHash('sha256').update(lock).digest('hex').slice(0, 16)}-${process.platform}-${process.arch}-node${process.versions.node.split('.')[0]}`;
  const cached = join(root, 'gate-cache', 'node_modules', key);
  const marker = (dir: string) => join(dir, 'node_modules', '.ctk-gate-lock');
  if (existsSync(marker(cached))) {
    cpSync(join(cached, 'node_modules'), join(tree, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    return `node_modules copied from the host's cache (lockfile ${key})`;
  }
  const e = await spawnGroup(['npm', 'ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: tree, env, log, timeoutMs: 10 * 60000 }).done;
  if (e.code !== 0) throw new Error(`npm ci failed (${e.error ?? (e.timedOut ? 'timed out' : `exit ${e.code}`)}): ${errorLine(log)}`);
  writeFileSync(marker(tree), `${key}\n`);
  if (!existsSync(cached)) {
    const tmp = `${cached}.tmp-${process.pid}`;
    cpSync(join(tree, 'node_modules'), join(tmp, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    try {
      renameSync(tmp, cached);
    } catch {
      rmSync(tmp, { recursive: true, force: true }); // another agent filled it first
    }
  }
  return `npm ci (lockfile ${key}); cached on the host for the next run`;
}
