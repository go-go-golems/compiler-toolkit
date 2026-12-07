// run.ts — run the scenarios and print what happened.
//
//   node sim/run.ts                 every scenario: its story, its expectations, a timeline
//   node sim/run.ts NAME…           some of them
//   node sim/run.ts --list          their names
//   node sim/run.ts --md FILE       also write the report as Markdown
//
// Exits 1 when an expectation does not hold.

import { writeFileSync } from 'node:fs';
import { hostTable, notes, requestTable, timeline } from './report.ts';
import { GROUPS, SCENARIOS } from './scenarios/index.ts';

const args = process.argv.slice(2);
if (args.includes('--list')) {
  for (const s of SCENARIOS) console.log(`${s.name.padEnd(24)}${s.title}`);
  process.exit(0);
}
const mdAt = args.indexOf('--md');
const mdFile = mdAt >= 0 ? args[mdAt + 1] : undefined;
const only = args.filter((a, i) => !a.startsWith('--') && (mdAt < 0 || i !== mdAt + 1));
for (const n of only) if (!SCENARIOS.some(s => s.name === n)) throw new Error(`no scenario ${n} (--list)`);

const md: string[] = ['# gated: the scenarios', '', 'Written by `node sim/run.ts --md`. Times are minutes:seconds on the simulated clock. In a timeline, `.` is a request waiting and `#` a request with at least one job running; the host rows show how many of a host\'s cores were busy.', ''];
let failed = 0;
let total = 0;
for (const g of GROUPS) {
  const wanted = g.scenarios.filter(s => !only.length || only.includes(s.name));
  if (!wanted.length) continue;
  console.log(`\n${'='.repeat(100)}\n${g.title}: ${g.about}`);
  md.push(`## ${g.title}`, '', g.about, '');
  for (const s of wanted) {
    const t0 = Date.now();
    const r = s.run();
    const bad = r.checks.filter(c => !c.ok).length;
    failed += bad;
    total += r.checks.length;
    console.log(`\n--- ${s.name}: ${s.title}  (${Date.now() - t0} ms)\n${s.story}\n`);
    for (const c of r.checks) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.text}`);
    const blocks = [
      { title: 'Requests', lines: requestTable(r.sim, 14) },
      { title: 'Hosts', lines: hostTable(r.sim) },
      { title: 'Timeline', lines: timeline(r.sim, 64, 14) },
      ...(r.notes ? [{ title: 'What the scheduler noted', lines: notes(r.sim, r.notes, 8) }] : []),
      ...(r.blocks ?? []),
    ];
    for (const b of blocks) console.log(`\n  ${b.title}\n${b.lines.map(l => `    ${l}`).join('\n')}`);
    md.push(`### ${s.name}: ${s.title}`, '', s.story, '', ...r.checks.map(c => `- ${c.ok ? '✓' : '✗ **does not hold:**'} ${c.text}`), '');
    for (const b of blocks) md.push(`**${b.title}**`, '', '```text', ...b.lines, '```', '');
  }
}
console.log(`\n${total - failed} of ${total} expectations hold${failed ? `; ${failed} do not` : ''}`);
md.splice(3, 0, `${total - failed} of ${total} expectations hold across ${SCENARIOS.length} scenarios.`, '');
if (mdFile) writeFileSync(mdFile, `${md.join('\n')}\n`);
process.exitCode = failed ? 1 : 0;
