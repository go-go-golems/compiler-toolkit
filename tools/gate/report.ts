// report.ts — a run as text: the summary on stdout (one line per suite and host, then every failure), and the
// Markdown block for a diary or a pull request (--md).

import type { GateRecord } from './records.ts';
import type { Run } from './types.ts';

export const duration = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

/** one suite's records on one host, compact: `v1 18830 (430 skipped), v2 52811 (1112 skipped)` */
function counts(records: GateRecord[], known: boolean): string {
  return records
    .map(r => {
      const extra = [r.failed ? `${r.failed} ${known ? 'known failures' : 'failed'}` : '', r.skipped ? `${r.skipped} skipped` : ''].filter(Boolean).join(', ');
      return `${r.runnerKey} ${r.passed}${extra ? ` (${extra})` : ''}`;
    })
    .join(', ');
}

interface Row {
  status: 'pass' | 'FAIL' | 'cached';
  host: string;
  suite: string;
  counts: string;
  time: string;
}

function rows(run: Run): Row[] {
  return run.jobs.map(j => {
    const recs = run.records.filter(r => r.suite === j.suite && r.host === j.host);
    const bad = run.verdicts.some(v => v.suite === j.suite && v.host === j.host && !v.ok);
    return {
      status: bad ? 'FAIL' : j.cached ? 'cached' : 'pass',
      host: j.host,
      suite: j.suite,
      counts: recs.length ? counts(recs, !!j.failuresAllowed) : (j.error ?? ''),
      time: j.cached ? `(passed ${j.cached.date.slice(0, 16).replace('T', ' ')})` : duration(j.ms),
    };
  });
}

/** the summary: one line per job, the failures, the verdict */
export function summary(run: Run): string {
  const R = rows(run);
  const w = (f: (r: Row) => string) => Math.max(0, ...R.map(r => f(r).length));
  const ws = w(r => r.suite),
    wh = w(r => r.host);
  const L: string[] = [];
  for (const r of R) L.push(`${r.status.padEnd(6)} ${r.host.padEnd(wh)}  ${r.suite.padEnd(ws)}  ${r.counts}  ${r.time}`);
  for (const n of run.notRun) L.push(`${'—'.padEnd(6)} ${''.padEnd(wh)}  ${n.suite.padEnd(ws)}  not run: ${n.why}`);
  if (run.leftOut?.length) L.push(`(left out by --hosts: ${run.leftOut.length} suite runs for ${[...new Set(run.leftOut.map(l => l.arch))].join(', ')})`);
  for (const h of run.hosts) if (h.error) L.push(`HOST   ${h.host}: ${h.error}`);
  const bad = run.verdicts.filter(v => !v.ok);
  if (bad.length) {
    L.push('', 'failures:');
    for (const v of bad) L.push(`  ${v.message}`);
  }
  const skipped = run.records.reduce((n, r) => n + r.skipped, 0);
  const cached = run.jobs.filter(j => j.cached).length;
  L.push(
    '',
    `gate ${run.tier}: ${run.verdict === 'pass' ? 'PASS' : 'FAIL'}: ${run.jobs.length} jobs on ${run.hosts.map(h => h.host).join(', ') || 'no host'}` +
      `${cached ? ` (${cached} cached)` : ''}, ${run.records.length} records, ${run.records.reduce((n, r) => n + r.passed, 0)} passed, ` +
      `${skipped} skipped${bad.length ? `, ${bad.length} failing verdicts` : ''}; ${duration(run.ms)}; tree ${run.tree.hash?.slice(0, 12) ?? '?'} ` +
      `(HEAD ${run.tree.head ?? '?'}${run.tree.dirty ? ' + changes' : ''})`,
  );
  return L.join('\n');
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** the run as a Markdown block */
export function markdown(run: Run): string {
  const L: string[] = [];
  L.push(`**Gate (${run.tier}): ${run.verdict === 'pass' ? 'PASS' : 'FAIL'}**, run \`${run.id}\`, ${run.started.slice(0, 16).replace('T', ' ')} UTC, ${duration(run.ms)}; ` +
    `tree \`${run.tree.hash?.slice(0, 12) ?? '?'}\` (HEAD ${run.tree.head ?? '?'}${run.tree.dirty ? ' with uncommitted changes' : ''}).`, '');
  for (const h of run.hosts)
    L.push(`- **${h.host}**: ${h.error ? `**${cell(h.error)}**` : `node ${h.toolchain?.node ?? '?'}, ${h.toolchain?.tools['clang'] ?? 'no clang'}${h.slot ? `; CPUs ${h.slot.cpus}${h.slot.waitedMs > 1000 ? `, waited ${duration(h.slot.waitedMs)} for a slot` : ''}` : ''}; ${duration(h.ms)}`}`);
  L.push('', '| | host | suite | records | time |', '|---|---|---|---|--:|');
  for (const r of rows(run)) L.push(`| ${r.status} | ${r.host} | ${r.suite} | ${cell(r.counts)} | ${cell(r.time)} |`);
  for (const n of run.notRun) L.push(`| — | | ${n.suite} | not run: ${cell(n.why)} | |`);
  if (run.leftOut?.length) L.push('', `Left out by \`--hosts\`: ${run.leftOut.length} suite runs for ${[...new Set(run.leftOut.map(l => l.arch))].join(', ')}.`);
  const bad = run.verdicts.filter(v => !v.ok);
  if (bad.length) L.push('', '**Failures:**', '', ...bad.map(v => `- ${cell(v.message.split('\n')[0]!)}`));
  return `${L.join('\n')}\n`;
}
