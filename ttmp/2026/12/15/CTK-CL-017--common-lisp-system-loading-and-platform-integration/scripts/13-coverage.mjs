// Check the complete set of upstream COMPARE-FILES jobs against the pinned
// input directory. A successful job prints T internally, one dot per CHECK,
// and a final JSON record after the result and progress assertions.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const files = readdirSync(join(process.argv[2], 'flexi-streams', 'test')).filter(f => f.endsWith('.txt')).sort();
const dir = new URL('../sources/', import.meta.url);
const jobs = readdirSync(dir).filter(f => /^13-files-.*\.txt$/.test(f)).sort();
const sources = new Set();
const pairs = new Set();
let answers = 0;
for (const job of jobs) {
  const lines = readFileSync(new URL(job, dir), 'utf8').trimEnd().split('\n').map(line => line.replace(/^\s*\|\s*/, ''));
  const summaries = lines.filter(line => line.startsWith('{"family":'));
  assert.equal(summaries.length, 1, job);
  const report = JSON.parse(summaries[0]);
  const progress = lines.filter(line => /^\.+$/.test(line)).join('').length;
  const all = files.filter(f => f.startsWith(report.family + '_'));
  assert(all.length > 0, job);
  // The six smaller families ran the complete, unsliced input. Only the
  // Unicode jobs restrict source names, with all target names retained.
  const selected = report.sources ?? all;
  assert.equal(report.destinations ?? report.variants, all.length, job);
  if (report.family === 'unicode_demo') assert.equal(selected.length, 3, job);
  else assert.deepEqual([...selected].sort(), all, job);
  for (const source of selected) {
    assert(all.includes(source), source);
    assert(!sources.has(source), 'overlap at ' + source);
    sources.add(source);
    for (const target of all) pairs.add(source + ' ' + target);
  }
  // Two copy functions × two input and two output directions in upstream.
  const expected = selected.length * all.length * 2 * 2 * 2;
  assert.equal(report.compared, expected, job);
  assert.equal(progress, expected, job);
  console.log(job, selected.length, 'sources ×', all.length, 'targets × 8 =', expected);
  answers += progress;
}
assert.deepEqual([...sources].sort(), files);
assert.equal(jobs.length, 11); // six complete families and five Unicode input groups
assert.equal(sources.size, 51);
assert.equal(pairs.size, 459);
assert.equal(answers, 3672);
console.log(JSON.stringify({ jobs: jobs.length, sources: sources.size, pairs: pairs.size, answers }));
