// 03-sim-test-files.ts — the test files of every workspace, as the simulation's model takes them for the items of the
// test/<ws> families (tools/gated/sim/test-files.json). A snapshot, so that gated's tests do not read every workspace's
// test directory (CTK-029 phase 6: their declared inputs; an enforced run found the model listing them). A stale
// snapshot only changes the model's item counts; rerun this when they should follow the repository.
//
//   node ttmp/2026/12/07/CTK-029--*/scripts/03-sim-test-files.ts

import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorkspaces } from '../../../../../../tools/gate/select.ts';

const repo = resolve(fileURLToPath(import.meta.url), '../../../../../../..');
const out: Record<string, string[]> = {};
for (const { dir } of readWorkspaces(repo)) {
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(join(repo, d), { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'out' || e.name.startsWith('.')) continue;
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.test\.(ts|mjs|js)$/.test(e.name)) files.push(p.slice(dir.length + 1));
    }
  };
  walk(dir);
  out[dir] = files.sort();
}
const file = join(repo, 'tools/gated/sim/test-files.json');
writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
console.log(`${file}: ${Object.values(out).reduce((n, f) => n + f.length, 0)} test files in ${Object.keys(out).length} workspaces`);
