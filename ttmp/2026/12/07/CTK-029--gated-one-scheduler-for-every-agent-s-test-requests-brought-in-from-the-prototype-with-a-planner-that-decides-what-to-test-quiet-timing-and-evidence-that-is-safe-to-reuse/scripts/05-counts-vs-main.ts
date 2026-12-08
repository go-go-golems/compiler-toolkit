// 05-counts-vs-main.ts — every suite's counts in a gated request's verdicts (`npm run gate -- wait ID --json FILE`)
// beside main's last gate records (the old driver's text log or Markdown table), as a Markdown table (CTK-029, diary
// log/05). Main's records: one or more files, the first that has a suite on a host wins.
//
//   node scripts/05-counts-vs-main.ts GATED.json MAIN.log|MAIN.md …

import { readFileSync } from 'node:fs';

type Counts = Map<string, { passed: number; failed: number; skipped: number }>;
const [gatedFile, ...mainFiles] = process.argv.slice(2);
if (!gatedFile || !mainFiles.length) throw new Error('GATED.json MAIN…');

const hostArch = (h: string) => (h === 'bling' ? 'arm64' : 'x64');
const main = new Map<string, { counts: Counts; from: string }>();
for (const f of mainFiles)
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    // `pass   uu     suite   k 1 (2 skipped), …   time`, or `| pass | uu | suite | k 1, … | time |`
    const m = /^\|?\s*(pass|FAIL)\s*\|?\s+(uu|bling|laptop)\s*\|?\s+(\S+)\s*\|?\s+(.*?)(?:\s{2,}|\s*\|\s*)\d+( min)?/.exec(line);
    if (!m) continue;
    const key = `${m[3]}@${hostArch(m[2]!)}`;
    if (main.has(key)) continue;
    const counts: Counts = new Map();
    for (const c of m[4]!.matchAll(/([\w+./-]+) (\d+)(?: \(([^)]*)\))?/g)) {
      const extra = c[3] ?? '';
      counts.set(c[1]!, { passed: Number(c[2]), failed: Number(/(\d+) (?:known failures|failed)/.exec(extra)?.[1] ?? 0), skipped: Number(/(\d+) skipped/.exec(extra)?.[1] ?? 0) });
    }
    main.set(key, { counts, from: f.split('/').slice(-1)[0]! });
  }

interface Dump {
  verdicts: { suite: string; arch: string; ok: boolean; records: { runnerKey: string; passed: number; failed: number; skipped: number }[] }[];
}
const dump = JSON.parse(readFileSync(gatedFile, 'utf8')) as Dump[];
const fmt = (c: Counts) => [...c].map(([k, v]) => `${k} ${v.passed}${v.failed ? ` (${v.failed} failed)` : ''}${v.skipped ? ` (${v.skipped} skipped)` : ''}`).join(', ');
const out = ['| suite | gated (this PR) | main | same |', '|---|---|---|---|'];
let same = 0;
let differ = 0;
let none = 0;
for (const v of dump.flatMap(d => d.verdicts)) {
  const key = `${v.suite}@${v.arch}`;
  const ours: Counts = new Map(v.records.map(r => [r.runnerKey, { passed: r.passed, failed: r.failed, skipped: r.skipped }]));
  const m = main.get(key);
  const eq = m && fmt(m.counts) === fmt(ours);
  if (!m) none++;
  else if (eq) same++;
  else differ++;
  out.push(`| ${key}${v.ok ? '' : ' (FAIL)'} | ${fmt(ours)} | ${m ? `${fmt(m.counts)} (${m.from})` : 'not in the records'} | ${!m ? '–' : eq ? 'yes' : '**no**'} |`);
}
out.push('', `${same} equal, ${differ} different, ${none} without a record on main`);
console.log(out.join('\n'));
