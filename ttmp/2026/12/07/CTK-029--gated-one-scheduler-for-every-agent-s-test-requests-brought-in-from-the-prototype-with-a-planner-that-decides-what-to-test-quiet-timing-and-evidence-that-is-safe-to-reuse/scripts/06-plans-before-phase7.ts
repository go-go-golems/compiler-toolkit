// 06-plans-before-phase7.ts — the planner's decisions before phase 7 moved this repository's setup into .gate.d/
// (design-doc/02 §7): every family of the catalogue with its resolved inputs, and for the pull requests of 2026-12-07
// and phase 6's single changed files, each event's requests. Written by tools/gated/test/plan-snapshot.ts's
// `snapshot`, which plan.test.ts runs again on the moved setup and compares.
//
//   node ttmp/2026/12/07/CTK-029--*/scripts/06-plans-before-phase7.ts OUT.json
//
// Run on ctk-029/gated at 90bc440 (before the move).

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = resolve(fileURLToPath(import.meta.url), '../../../../../../..');
const out = process.argv[2];
if (!out) throw new Error('OUT.json');
const imp = (p: string) => import(pathToFileURL(join(repo, p)).href);
const { catalogue } = await imp('tools/gated/src/catalogue.ts');
const { changeOf, plan } = await imp('tools/gated/src/plan.ts');
const { snapshot, ONE_FILE } = await imp('tools/gated/test/plan-snapshot.ts');
const cat = catalogue();
const prs = JSON.parse(readFileSync(join(repo, 'tools/gated/test/fixtures/prs-2026-12-07.json'), 'utf8')) as { name: string; files: string[]; roots: Record<string, unknown> }[];
const cases = [...prs.map(p => ({ name: p.name, files: p.files, roots: p.roots })), ...ONE_FILE.map((f: string) => ({ name: f, files: [f], roots: {} }))];
const snap = snapshot(cat.families, cases, (event: string, c: { files: string[]; roots: Record<string, unknown> }) =>
  plan({ event, change: changeOf(cat, c.files, new Map(Object.entries(c.roots))), inputs: (f: { name: string; variant: string }, arch: string) => `${f.name}|${f.variant}|${arch}`, tree: 'T', requester: 'agent', task: 'case', cat }),
);
writeFileSync(out, `${JSON.stringify({ before: '90bc440', ...snap })}\n`);
console.log(`${snap.families.length} families, ${snap.demands.length} distinct demands, ${snap.plans.length} plans (${cases.length} cases × 7 events) → ${out}`);
