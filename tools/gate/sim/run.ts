// run.ts — run the scenarios and print what happened.
//
//   node sim/run.ts                 every scenario: its story, its expectations, a timeline
//   node sim/run.ts NAME…           some of them
//   node sim/run.ts --list          their names
//   node sim/run.ts --md FILE       also write the report as Markdown
//   node sim/run.ts NAME --serve [--port 8731] [--speed 60] [--start MIN] [--at-end]
//                                   run one scenario, then play it back through the dashboard (sim/replay.ts) on
//                                   http://127.0.0.1:PORT/ until interrupted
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
const valued = ['--md', '--port', '--speed', '--start'];
const value = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const mdFile = value('--md');
const only = args.filter((a, i) => !a.startsWith('--') && !valued.includes(args[i - 1] ?? ''));
for (const n of only) if (!SCENARIOS.some(s => s.name === n)) throw new Error(`no scenario ${n} (--list)`);
if (args.includes('--serve')) {
  if (only.length !== 1) throw new Error('--serve plays one scenario: node sim/run.ts NAME --serve');
  const s = SCENARIOS.find(x => x.name === only[0])!;
  const r = s.run();
  console.log(`${s.name}: ${s.title}\n  ${r.checks.filter(c => c.ok).length} of ${r.checks.length} expectations hold`);
  const { replay } = await import('./replay.ts');
  const { serveDashboard } = await import('../src/dash.ts');
  const src = replay(r.sim, { speed: Number(value('--speed') ?? 60), atEnd: args.includes('--at-end'), fromMs: Number(value('--start') ?? 0) * 60_000 });
  const dash = await serveDashboard(src, { name: `replay · ${s.name}`, mode: 'replay', scenario: s.title }, { port: Number(value('--port') ?? 8731) });
  console.log(`  ${(src.end / 60_000).toFixed(1)} simulated minutes at ${args.includes('--at-end') ? 'its end' : `${value('--speed') ?? 60}x`}: ${dash.url}  (Ctrl-C stops)`);
  await new Promise<void>(res => process.once('SIGINT', () => void dash.close().then(res)));
  process.exit(0);
}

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
