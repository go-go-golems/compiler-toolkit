// 04-test262-failures.mjs — what failed in a test262 records file (ctk-records/2, from 03-test262-baseline.sh or the
// gate's results.jsonl), the queries the diary's steps 4–5 ran by hand:
//   node scripts/04-test262-failures.mjs RECORDS [reasons|dirs|real|native] [N]
//   reasons  the failures counted by reason (refusals, uncaught errors, parse errors), N most frequent (default)
//   dirs     the real failures (not refusals) grouped by directory, with one sample each: where to look for bugs
//   real     every real failure on ign: item and error
//   native   the native failures that are not ign's ("fails on ign" excluded), counted by reason
import { readFileSync } from 'node:fs';

const [file, mode = 'reasons', n = '40'] = process.argv.slice(2);
if (!file) throw new Error('usage: 04-test262-failures.mjs RECORDS [reasons|dirs|real|native] [N]');
const records = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const fails = records.filter(r => r.outcome !== 'pass');
const reason = r => {
  const w = r.error ?? r.outcome;
  const refused = /not compiled: (.*?)(?: \(at \d+\))?\)/.exec(w) ?? /refused: (.*?)(?: \(at \d+\))?$/.exec(w);
  if (refused) return `refused: ${refused[1]}`;
  const uncaught = /^(?:fails on ign: )?uncaught (\w+)/.exec(w);
  if (uncaught) return `uncaught ${uncaught[1]}`;
  return w.replace(/\d+/g, 'N').slice(0, 90);
};
const real = r => !/^refused|refused:|not compiled:|SyntaxError from the parser/.test(r.error ?? '');
const count = (rs, key) => {
  const c = new Map();
  for (const r of rs) c.set(key(r), (c.get(key(r)) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1]);
};
const pass = records.length - fails.length;
console.log(`${file}: ${pass} of ${records.length} pass`);
if (mode === 'reasons') for (const [k, v] of count(fails, reason).slice(0, Number(n))) console.log(String(v).padStart(6), k);
else if (mode === 'dirs') {
  const rs = fails.filter(r => r.key === 'ign' && real(r));
  const by = new Map();
  for (const r of rs) {
    const d = r.item.split('/').slice(1, 4).join('/');
    by.set(d, [...(by.get(d) ?? []), r]);
  }
  for (const [d, x] of [...by].sort((a, b) => b[1].length - a[1].length).slice(0, Number(n)))
    console.log(String(x.length).padStart(4), d, '|', x[0].item.split('/').pop(), '|', (x[0].error ?? '').slice(0, 150));
} else if (mode === 'real') for (const r of fails.filter(r => r.key === 'ign' && real(r))) console.log(r.item, '|', (r.error ?? '').slice(0, 160));
else if (mode === 'native') {
  const rs = fails.filter(r => r.key === 'native' && !(r.error ?? '').startsWith('fails on ign'));
  const ran = records.filter(r => r.key === 'native' && !(r.error ?? '').startsWith('fails on ign'));
  console.log(`native, of the tests that pass on ign: ${ran.length - rs.length} of ${ran.length} pass`);
  for (const [k, v] of count(rs, reason)) console.log(String(v).padStart(6), k);
} else throw new Error(`unknown mode ${mode}`);
