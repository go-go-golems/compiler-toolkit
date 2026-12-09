// plans.ts — the planner's recorded plans (CTK-JS-010 design §6b): what this repository's .gate.d/ plans for 19 fixed
// changes (the pull requests of 2026-12-07 and phase 6's single changed files) at every event, and every family's
// definition, as one data file, fixtures/plans.json, that test/plans.test.ts compares the planner with.
//
//   npm run -w tools/gate plans:update        rewrite fixtures/plans.json from the current .gate.d/
//
// A change to what is planned is a diff of that file in review: read it, then commit it with the change. A merge
// conflict in it is resolved by taking either side and running the command.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { changeOf, plan } from '../src/plan.ts';
import type { Demand } from '../src/types.ts';
import { EVENTS } from '../types.ts';
import type { Event } from '../types.ts';
import type { PrChanges } from './prs.ts';
import { catalogue } from './repo.ts';

export const PLANS_FILE = new URL('./fixtures/plans.json', import.meta.url);
export const UPDATE = 'npm run -w tools/gate plans:update';

/** phase 6's single changed files (CTK-029 scripts/04): where declared inputs differ from whole workspaces */
export const ONE_FILE = [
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

export interface Plans {
  about: string[];
  /** per case, per event: its requests' demands, one line each, or the event's refusal */
  cases: Record<string, Record<string, Record<string, string[]> | { error: string }>>;
  /** per family: what it is and what it reads */
  families: Record<string, Record<string, unknown>>;
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** a demand as one line: what runs, where, how strongly, how wide, on what */
export function demandLine(d: Demand): string {
  const parts = [`${d.suite ?? d.family}${d.variant && !d.suite ? ` ${d.variant}` : ''} @${d.arch}`, d.strength, `cores ${d.cores}${d.upTo ? `-${d.upTo}` : ''}`];
  if (d.batch) parts.push(`batch ${d.batch}`);
  parts.push(d.itemize ? 'listed' : `${d.items.length} item${d.items.length === 1 ? '' : 's'}`);
  if (d.preemptible || d.preemptibleListed) parts.push('preemptible');
  if (d.maxItems) parts.push(`at most ${d.maxItems} items a job`);
  if (d.needs?.length) parts.push(`needs ${d.needs.join(',')}`);
  if (d.memoryHeavy) parts.push('memory-heavy');
  if (d.after?.length) parts.push(`after ${d.after.join(',')}`);
  if (d.label) parts.push(`label ${d.label}`);
  return parts.join(' ');
}

/** what the planner plans now, for every case and event, and every family */
export function currentPlans(): Plans {
  const cat = catalogue();
  const prs = JSON.parse(readFileSync(new URL('./fixtures/prs-2026-12-07.json', import.meta.url), 'utf8')) as PrChanges[];
  const cases = [...prs.map(p => ({ name: p.name, files: p.files, roots: p.roots as Record<string, unknown> })), ...ONE_FILE.map(f => ({ name: f, files: [f], roots: {} }))];
  const out: Plans = {
    about: [
      `The planner's decisions for this repository's .gate.d/, written by \`${UPDATE}\` (tools/gate/test/plans.ts); test/plans.test.ts compares the planner with it.`,
      'A change to what is planned shows here as a diff: review it, and commit it with the change. On a merge conflict in this file, take either side and run the command.',
    ],
    cases: {},
    families: {},
  };
  for (const c of cases) {
    const change = changeOf(cat, c.files, new Map(Object.entries(c.roots)) as never);
    const byEvent: Plans['cases'][string] = {};
    for (const event of EVENTS as readonly Event[]) {
      try {
        const p = plan({ event, change, inputs: () => 'in', tree: 'T', requester: 'agent', task: 'case', cat });
        const reqs: Record<string, string[]> = {};
        p.requests.forEach((r, i) => {
          reqs[`request ${i + 1}: ${r.event}${r.budgetMs !== undefined ? `, budget ${round(r.budgetMs / 60000)} min` : ''}`] = r.demands.map(demandLine).sort();
        });
        if (p.onRequest.length) reqs['on request (--engines, --suites)'] = [...p.onRequest].sort();
        byEvent[event] = reqs;
      } catch (e) {
        byEvent[event] = { error: (e as Error).message };
      }
    }
    out.cases[c.name] = byEvent;
  }
  for (const f of cat.families) {
    const i = f.inputs;
    out.families[f.variant ? `${f.name}#${f.variant}` : f.name] = {
      archs: f.archs,
      cores: f.cores,
      ...(f.suite?.upTo ? { upTo: f.suite.upTo } : {}),
      ...(f.suite?.batch ? { batch: f.suite.batch } : {}),
      minutes: round(f.minutes),
      timeoutMin: f.timeoutMin,
      items: f.itemized ? f.items.length : f.suite?.list ? 'listed' : f.items.length,
      engine: f.engine ?? null,
      tiers: f.tiers,
      onRequest: f.onRequest,
      needs: f.needs,
      memoryHeavy: !!f.memoryHeavy,
      inputs: { workspaces: i.workspaces, own: i.own, globs: i.globs, data: i.data, tools: i.tools, npm: !!i.npm, ...(i.unenforced ? { unenforced: i.unenforced } : {}), definition: i.definition ?? null },
    };
  }
  return out;
}

export const readPlans = (): Plans => JSON.parse(readFileSync(PLANS_FILE, 'utf8')) as Plans;

/** the differences between two snapshots, readable: per case and event the demands added (+) and removed (-), per
 * family the fields that changed */
export function diffPlans(want: Plans, got: Plans): string[] {
  const out: string[] = [];
  const keys = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const c of keys(want.cases, got.cases)) {
    const w = want.cases[c] ?? {};
    const g = got.cases[c] ?? {};
    if (!want.cases[c] || !got.cases[c]) {
      out.push(`case ${c}: ${want.cases[c] ? 'gone' : 'new'}`);
      continue;
    }
    for (const e of keys(w, g)) {
      const a = JSON.stringify(w[e] ?? null);
      const b = JSON.stringify(g[e] ?? null);
      if (a === b) continue;
      out.push(`${c} ${e}:`);
      const lines = (x: unknown) => (x && typeof x === 'object' && !('error' in x) ? Object.entries(x as Record<string, string[]>).flatMap(([r, ds]) => ds.map(d => `${r} | ${d}`)) : [`error: ${(x as { error?: string } | undefined)?.error ?? 'none'}`]);
      const wl = lines(w[e]);
      const gl = lines(g[e]);
      for (const l of wl) if (!gl.includes(l)) out.push(`  - ${l}`);
      for (const l of gl) if (!wl.includes(l)) out.push(`  + ${l}`);
    }
  }
  for (const f of keys(want.families, got.families)) {
    const w = want.families[f];
    const g = got.families[f];
    if (!w || !g) {
      out.push(`family ${f}: ${w ? 'gone' : 'new'}`);
      continue;
    }
    for (const k of keys(w, g)) {
      const a = JSON.stringify(w[k] ?? null);
      const b = JSON.stringify(g[k] ?? null);
      if (a !== b) out.push(`family ${f} ${k}:`, `  - ${a}`, `  + ${b}`);
    }
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!process.argv.includes('--update')) {
    console.error(`usage: node test/plans.ts --update   (${UPDATE}): rewrites ${fileURLToPath(PLANS_FILE)}`);
    process.exit(2);
  }
  const p = currentPlans();
  writeFileSync(PLANS_FILE, `${JSON.stringify(p, null, 1)}\n`);
  console.log(`${fileURLToPath(PLANS_FILE)}: ${Object.keys(p.cases).length} cases, ${Object.keys(p.families).length} families`);
}
