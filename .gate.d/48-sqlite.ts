// 48-sqlite.ts — apps/sqlite (CTK-SQLITE-001): programs for SQLite's virtual machine. Its workspace tests and type-check
// are 10-suites-packages.ts's TESTS; this file declares their data:
//
//   sqlite-vdbe (fetch)  SQLite 3.54.1 extracted with apps/sqlite's patch, into $CTK_THIRD_PARTY. The archive and its
//                        sha256 are apps/c/realworld/sqlite's; the patch makes it an extraction of its own

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GateConfig } from '@go-go-golems/ctk-gate';

const WS = 'apps/sqlite';

/** the patched extraction's directory name, as apps/c/realworld/manifest.ts's loadProject makes it */
function extraction(root: string): { dir: string; pin: string } | null {
  const ours = join(root, WS, 'sqlite'), file = join(ours, 'manifest.json');
  if (!existsSync(file)) return null;
  const m = JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; archives: { sha256: string }[]; patches: string[] };
  const h = createHash('sha256');
  for (const x of m.patches) h.update(readFileSync(join(ours, x.slice(5)))).update('\0');
  return { dir: `${m.name}-${m.version}-patched-${h.digest('hex').slice(0, 12)}`, pin: m.archives.map(a => a.sha256).join('+') };
}

export default (g: GateConfig) => {
  const x = extraction(g.root);
  if (!x) return;
  g.fetch({ name: 'sqlite-vdbe', what: "SQLite 3.54.1 with apps/sqlite's patch (apps/sqlite/src/cli.ts fetch)", argv: ['node', '--conditions=ctk-source', `${WS}/src/cli.ts`, 'fetch'], dir: x.dir });
  g.dataPins(() => ({ 'sqlite-vdbe': x.pin }));
};
