// 03-parity.ts — the old gates' counts against tools/gate's on the same tree (CTK-017): tools/uu/gates.sh's
// results.txt and log (uu), the bling suite's logs (02-old-gates-on-main.sh), and the new gate's run records.
// Prints one row per count: key, old, new, equal; exits 1 when one differs.
//   node 03-parity.ts --uu-results results.txt --uu-log uu-gates.log --bling-dir DIR --run RUN.json [--run RUN2.json]

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
const runs = argv.flatMap((a, i) => (argv[i - 1] === '--run' ? [a] : []));
interface Rec { key: string; host: string; passed: number; failed: number; suite: string }
const recs: Rec[] = runs.flatMap(f => (JSON.parse(readFileSync(f, 'utf8')) as { records: Rec[] }).records);
const rows: [string, string, number | string, number | string][] = [];
const add = (host: string, key: string, old: number | string, nu: number | string) => rows.push([host, key, old, nu]);
const sum = (host: string, pred: (r: Rec) => boolean) => recs.filter(r => r.host === host && pred(r)).reduce((n, r) => n + r.passed, 0);
const failed = (host: string, pred: (r: Rec) => boolean) => recs.filter(r => r.host === host && pred(r)).reduce((n, r) => n + r.failed, 0);

const uuRes = opt('--uu-results');
if (uuRes && existsSync(uuRes)) {
  for (const line of readFileSync(uuRes, 'utf8').split('\n').filter(Boolean)) {
    const [key, p, f] = line.split(' ');
    if (key === 'test') {
      add('uu', 'npm test: passed (every workspace, both modes; tools/gate excluded)', Number(p), sum('uu', r => r.key.startsWith('test/') && !r.key.startsWith('test/tools/gate/')));
      add('uu', 'npm test: failed', Number(f), failed('uu', r => r.key.startsWith('test/')));
    } else if (key!.startsWith('spec/')) add('uu', key!, Number(p), recs.find(r => r.host === 'uu' && r.key === key)?.passed ?? 'missing');
    else {
      const nk = `corpus/${key}`;
      add('uu', key!, Number(p), recs.find(r => r.host === 'uu' && r.key === nk)?.passed ?? 'missing');
    }
  }
}
const uuLog = opt('--uu-log');
if (uuLog && existsSync(uuLog)) {
  const m = /check: (\d+) of (\d+) cells/.exec(readFileSync(uuLog, 'utf8'));
  add('uu', 'bench check: cells equal to clang', m ? Number(m[1]) : 'missing', sum('uu', r => r.suite === 'bench'));
}
const bd = opt('--bling-dir');
if (bd && existsSync(bd)) {
  const t = readFileSync(join(bd, 'bling-npm-test.log'), 'utf8');
  const passes = [...t.matchAll(/^ℹ pass (\d+)$/gm)].map(m => Number(m[1]));
  add('bling', 'apps/wasm npm test, checks off', passes[0] ?? 'missing', recs.find(r => r.host === 'bling' && r.key === 'test/apps/wasm/checks-off')?.passed ?? 'missing');
  add('bling', 'apps/wasm npm test, checks on', passes[1] ?? 'missing', recs.find(r => r.host === 'bling' && r.key === 'test/apps/wasm/checks-on')?.passed ?? 'missing');
  for (const [log, eng] of [['bling-spec-plain.log', 'native'], ['bling-spec-checked.log', 'native-checked']] as const) {
    const s = readFileSync(join(bd, log), 'utf8');
    for (const v of ['v1', 'v2']) {
      const m = new RegExp(`^${v}: (\\d+) passed, (\\d+) failed`, 'm').exec(s);
      add('bling', `spec a64 ${eng} ${v}`, m ? Number(m[1]) : 'missing', recs.find(r => r.host === 'bling' && r.key === `spec/${eng}/${v}`)?.passed ?? 'missing');
    }
  }
  const m = /check: (\d+) of (\d+) cells/.exec(readFileSync(join(bd, 'bling-bench-check.log'), 'utf8'));
  add('bling', 'bench check: cells equal to clang', m ? Number(m[1]) : 'missing', sum('bling', r => r.suite === 'bench'));
}
let bad = 0;
console.log('| host | count | old | new | |\n|---|---|--:|--:|---|');
for (const [h, k, o, n] of rows) {
  const eq = o === n;
  if (!eq) bad++;
  console.log(`| ${h} | ${k} | ${o} | ${n} | ${eq ? 'equal' : '**differs**'} |`);
}
console.log(`\n${rows.length} counts, ${bad} differ`);
process.exitCode = bad ? 1 : 0;
