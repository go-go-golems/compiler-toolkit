// 05-test262-gcc-diff.ts — CTK-JS-020 build diary step 3: the interp failures of test262 (records of 06-test262-runs.sh)
// re-run on QuickJS built by gcc from the same sources (04-qjs-gcc-reference.sh): which fail there too.
//   usage: node --conditions=ctk-source 05-test262-gcc-diff.ts INTERP-RECORDS QJS-GCC
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fetchTest262, parseMeta, programOf, verdict } from '../../../../../../apps/qjs/tools/test262.ts';
const [records, gcc] = process.argv.slice(2);
const dir = fetchTest262({ offline: true });
const fails = readFileSync(records, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.outcome === 'fail');
let same = 0; const differ: string[] = [];
for (const r of fails) {
  const path = r.item.slice('interp/'.length);
  const text = readFileSync(join(dir, 'test', path), 'utf8');
  const meta = parseMeta(text);
  const early = !!meta.negative && (meta.negative.phase === 'parse' || meta.negative.phase === 'early');
  const p = spawnSync(gcc, early ? ['--compile', '-', '-'] : ['-'], { input: programOf(dir, text, meta), encoding: 'latin1', timeout: 30000 });
  const v = verdict(meta, early, { code: p.status ?? -1, stdout: p.stdout, stderr: p.stderr, signal: p.signal });
  if (v.outcome === 'fail') same++; else differ.push(path);
}
console.log(`${fails.length} interp failures: ${same} fail on the gcc build too; pass there: ${differ.length}`, differ);
