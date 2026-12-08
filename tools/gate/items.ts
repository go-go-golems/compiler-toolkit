// items.ts — a suite's items, as its runner lists them (docs/user-guide.md §3). The lister of a suite is its `list` argv
// (the runner's own `--list-items`), run in the suite's directory with the same placeholders as its argv; it prints one
// item per line and runs nothing. A suite without one is a single item, run whole (a workspace's npm test runs every
// file of it; a type-check). The server lists a request's suites on a host before it submits (job.ts `--list`).
//
// What GATED_ITEMS may name for a suite's job is exactly what its lister prints; its job's ctk-records/2 lines use the
// same names.

import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Suite } from './types.ts';

const run = promisify(execFile);

export interface ListOptions {
  /** the tree the suite runs in */
  tree: string;
  /** the third-party directory (default: $CTK_THIRD_PARTY, else `_third_party` beside the tree, as the agent's) */
  thirdParty?: string;
  env?: NodeJS.ProcessEnv;
}

/** the suite's items, in its runner's order; null when it has no lister (one item, run whole) */
export async function listItems(suite: Suite, o: ListOptions): Promise<string[] | null> {
  if (!suite.list) return null;
  const tree = o.tree;
  const env = { ...(o.env ?? process.env) };
  delete env['GATED_ITEMS'];
  delete env['GATED_RESULTS'];
  const thirdParty = o.thirdParty ?? (env['CTK_THIRD_PARTY'] || join(tree, '..', '_third_party'));
  const argv = suite.list.map(a => a.replaceAll('{thirdParty}', thirdParty).replaceAll('{jobs}', String(suite.jobs)));
  const { stdout } = await run(argv[0]!, argv.slice(1), { cwd: join(tree, suite.cwd), env, maxBuffer: 1 << 26 });
  return stdout.split('\n').filter(Boolean);
}
