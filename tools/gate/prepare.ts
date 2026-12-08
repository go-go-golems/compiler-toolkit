// prepare.ts — getting a tree ready to run suites in: node_modules for its lockfile (from the host's cache, or npm ci),
// and the line of a log that says what went wrong. The gate's agent (agent.ts) and gated's jobs (job.ts) share them.

import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { spawnGroup, tailOf } from './proc.ts';

/** the line of a log that says what went wrong: the last that looks like an error, else the last */
export function errorLine(log: string): string {
  const lines = tailOf(log, 40);
  return [...lines].reverse().find(l => /\b\w*Error\b|error:|ERR_/.test(l))?.trim() ?? lines.at(-1) ?? '(empty log)';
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
