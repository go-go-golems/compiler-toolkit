// 45-rule-check.ts — long runs of the rule checker (apps/c/test/rulecheck.ts; npm test runs it on a small budget in
// apps/c/test/rules.test.ts). Every rewrite rule of apps/c/src/opt.ts and every pass (fold, combine-stores, cse, licm,
// sr, tre, inline), `--cases` random cases each (a case in which the rewrite does not fire is retried, up to twice as
// many), plus the effect-order probes of each rule (`--probe-seeds` per pair of variables and place). Prints a table
// per rule or pass, then the first counterexample of each that has one and the first case of each that needed a
// precondition. Exit code 1 when some rule or pass changed what a tree does.
//
//   node --conditions=ctk-source --stack-size=4000 45-rule-check.ts [--cases 1000] [--seed 1] [--probe-seeds 5]
//        [--only REGEX] [--json FILE]

import { writeFileSync } from 'node:fs';
import { checkAll, describe, PRECONDITIONS } from '../../../../../../apps/c/test/rulecheck.ts';

const argv = process.argv.slice(2);
const opt = (f: string, d: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const cases = Number(opt('--cases', '1000'));
const seed = Number(opt('--seed', '1'));
const probeSeeds = Number(opt('--probe-seeds', '5'));
const only = argv.includes('--only') ? new RegExp(opt('--only', '')) : undefined;
const json = opt('--json', '');

const t0 = performance.now();
const tallies = checkAll({ cases, seed, probeSeeds, only });
const s = ((performance.now() - t0) / 1000).toFixed(1);

console.log(`rule checker: ${tallies.length} rules and passes, ${cases} random cases each (seed ${seed}), ${probeSeeds} seeds per probe, ${s} s\n`);
console.log(`${'rule or pass'.padEnd(22)} ${'cases'.padStart(6)} ${'probes'.padStart(6)} ${'fired'.padStart(6)} ${'same'.padStart(6)} ${'differ'.padStart(6)} ${'pre'.padStart(5)} ${'incon'.padStart(5)}`);
for (const t of tallies)
  console.log(`${t.name.padEnd(22)} ${String(t.cases).padStart(6)} ${String(t.probes).padStart(6)} ${String(t.fired).padStart(6)} ${String(t.same).padStart(6)} ${String(t.differ).padStart(6)} ${String(t.precondition).padStart(5)} ${String(t.inconclusive).padStart(5)}`);
const bad = tallies.filter(t => t.first);
for (const t of bad) console.log(`\nCOUNTEREXAMPLE\n${describe(t.first!)}`);
const pres = tallies.filter(t => t.firstPre);
if (pres.length) {
  console.log('\npreconditions (a difference only where the case violates one):');
  for (const p of new Set(pres.map(t => t.firstPre!.pre!))) console.log(`  ${p}: ${PRECONDITIONS[p]}\n    assumed by: ${pres.filter(t => t.firstPre!.pre === p).map(t => t.name).join(', ')}`);
  for (const t of pres) console.log(`\n${describe(t.firstPre!)}`);
}
if (json) writeFileSync(json, JSON.stringify({ cases, seed, probeSeeds, seconds: Number(s), tallies }, (_, v) => (typeof v === 'bigint' ? `${v}n` : v), 1));
console.log(`\n${bad.length ? `${bad.length} rules or passes changed what a tree does: ${bad.map(t => t.name).join(', ')}` : 'no rule or pass changed what a tree does'}`);
process.exitCode = bad.length ? 1 : 0;
