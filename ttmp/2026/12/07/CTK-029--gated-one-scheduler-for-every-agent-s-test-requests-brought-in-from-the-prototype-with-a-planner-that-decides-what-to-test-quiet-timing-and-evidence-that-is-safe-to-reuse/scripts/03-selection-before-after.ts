// 03-selection-before-after.ts — what `npm run gate -- affected` selects for the pull requests of 2026-12-07 (the
// planner's fixture, tools/gated/test/fixtures/prs-2026-12-07.json), before phase 6 (ctk-029/gated 2a09639: whole
// workspaces, a root file reaches everything) and now (declared inputs, root files read precisely). Suites, runs (a
// suite on each of its architectures) and core-minutes (minutes × cores, suites.ts's numbers for uu).
//
//   node ttmp/2026/12/07/CTK-029--*/scripts/03-selection-before-after.ts [BEFORE-REV]
//
// The old gate is taken from git (`git archive BEFORE-REV`) into a temporary directory and imported from there.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = resolve(fileURLToPath(import.meta.url), '../../../../../../..');
const before = process.argv[2] ?? '2a09639';
const old = mkdtempSync(join(tmpdir(), 'ctk-sel-before-'));
try {
  execFileSync('sh', ['-c', `git -C "${repo}" archive ${before} tools/gate apps/c/realworld package.json | tar -x -C "${old}"`]);
  type Sel = { runs: { host: { name: string }; suites: { name: string; minutes: number; jobs: number }[] }[] };
  const oldSelect = (await import(pathToFileURL(join(old, 'tools/gate/select.ts')).href)) as {
    affected: (ws: unknown, files: string[], readers: Map<string, string[]>) => unknown;
    select: (suites: unknown[], o: unknown) => Sel;
  };
  const oldSuites = ((await import(pathToFileURL(join(old, 'tools/gate/suites.ts')).href)) as { SUITES: unknown[] }).SUITES;
  const sel = await import(pathToFileURL(join(repo, 'tools/gate/select.ts')).href);
  const { SUITES } = await import(pathToFileURL(join(repo, 'tools/gate/suites.ts')).href);
  const { HOSTS } = await import(pathToFileURL(join(repo, 'tools/gate/hosts.ts')).href);
  const hostOf = { x64: HOSTS.uu, arm64: HOSTS.bling };
  const ws = sel.readWorkspaces(repo);
  const prs = JSON.parse(readFileSync(join(repo, 'tools/gated/test/fixtures/prs-2026-12-07.json'), 'utf8')) as { name: string; files: string[]; roots: Record<string, unknown> }[];
  const count = (s: Sel) => {
    const runs = s.runs.flatMap(r => r.suites);
    return { suites: new Set(runs.map(x => x.name)).size, runs: runs.length, coreMin: Math.round(runs.reduce((n, x) => n + x.minutes * x.jobs, 0)) };
  };
  console.log(`| pull request | files | before (${before}): suites / runs / core-min | now: suites / runs / core-min |`);
  console.log('|---|--:|--:|--:|');
  for (const pr of prs) {
    const b = count(oldSelect.select(oldSuites, { tier: 'affected', affected: oldSelect.affected(ws, pr.files, new Map()), hostOf }));
    const a = count(sel.select(SUITES, { tier: 'affected', affected: sel.affected(ws, pr.files, new Map(Object.entries(pr.roots))), hostOf }));
    console.log(`| ${pr.name} | ${pr.files.length} | ${b.suites} / ${b.runs} / ${b.coreMin} | ${a.suites} / ${a.runs} / ${a.coreMin} |`);
  }
  // where declared inputs differ: one changed file each (no root files among them, so no git is needed)
  const ONE = [
    'apps/c/test/realworld.test.ts',
    'apps/c/realworld/zstd/manifest.json',
    'apps/c/corpus/gcc-torture.ts',
    'packages/mid/test/opt.test.ts',
    'apps/wasm/test/remat.test.ts',
    'apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r5.json',
    'apps/c/README.md',
    'tools/uu/timed.sh',
    '.github/workflows/test.yml',
    'README.md',
  ];
  console.log('');
  console.log(`| one changed file | before (${before}): suites / runs / core-min | now: suites / runs / core-min |`);
  console.log('|---|--:|--:|');
  for (const f of ONE) {
    const b = count(oldSelect.select(oldSuites, { tier: 'affected', affected: oldSelect.affected(ws, [f], new Map()), hostOf }));
    const a = count(sel.select(SUITES, { tier: 'affected', affected: sel.affected(ws, [f], new Map([['npm:workspaces', { dirs: [] }]])), hostOf }));
    console.log(`| ${f} | ${b.suites} / ${b.runs} / ${b.coreMin} | ${a.suites} / ${a.runs} / ${a.coreMin} |`);
  }
} finally {
  rmSync(old, { recursive: true, force: true });
}
