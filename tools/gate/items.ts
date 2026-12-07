// items.ts — a suite's items, as its runner lists them (README.md, "Items"). The lister of a suite is its `list` argv
// (suites.ts: the runner's own `--list-items`), run in the suite's directory with the same placeholders as its argv; it
// prints one item per line and runs nothing. A suite without one is a single item, run whole: the package tests (npm
// test runs every file of a workspace), the type-checks and apps/gb's checks.
//
//   node tools/gate/items.ts SUITE…     print each suite's items, `SUITE<TAB>ITEM` per line
//
// What GATED_ITEMS may name for a suite's job is exactly what its lister prints; its job's ctk-records/2 lines use the
// same names.

import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SUITES } from './suites.ts';
import type { Suite } from './types.ts';

const run = promisify(execFile);
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export interface ListOptions {
  /** the tree the suite runs in (default: this repository) */
  tree?: string;
  /** the third-party directory (default: $CTK_THIRD_PARTY, else `_third_party` beside the tree, as the agent's) */
  thirdParty?: string;
  env?: NodeJS.ProcessEnv;
}

/** the suite's items, in its runner's order; null when it has no lister (one item, run whole) */
export async function listItems(suite: Suite, o: ListOptions = {}): Promise<string[] | null> {
  if (!suite.list) return null;
  const tree = o.tree ?? REPO;
  const env = { ...(o.env ?? process.env) };
  delete env['GATED_ITEMS'];
  delete env['GATED_RESULTS'];
  const thirdParty = o.thirdParty ?? (env['CTK_THIRD_PARTY'] || join(tree, '..', '_third_party'));
  const argv = suite.list.map(a => a.replaceAll('{thirdParty}', thirdParty).replaceAll('{jobs}', String(suite.jobs)));
  const { stdout } = await run(argv[0]!, argv.slice(1), { cwd: join(tree, suite.cwd), env, maxBuffer: 1 << 26 });
  return stdout.split('\n').filter(Boolean);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2);
  if (!names.length) {
    process.stderr.write('usage: node tools/gate/items.ts SUITE… (suites with a lister: ' + SUITES.filter(s => s.list).length + ' of ' + SUITES.length + ')\n');
    process.exitCode = 2;
  }
  for (const n of names) {
    const s = SUITES.find(x => x.name === n);
    if (!s) throw new Error(`no suite ${n}`);
    const items = await listItems(s);
    process.stdout.write((items ?? ['(one item: the suite has no lister)']).map(i => `${n}\t${i}\n`).join(''));
  }
}
