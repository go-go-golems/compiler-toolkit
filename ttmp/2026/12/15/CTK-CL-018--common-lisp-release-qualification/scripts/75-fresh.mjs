// Each selected case is the first and only attempted entry in its own
// process. Its chapter and all preceding chapters are still registered.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measure, publish } from './71-measure.mjs';

const [cache, history, manifest, group] = process.argv.slice(2);
assert.ok(group === 'printer' || group === 'other');
const cases = readFileSync(manifest, 'utf8').trimEnd().split('\n').slice(1);
const names = cases.map(line => line.split('\t'))
  .filter(([, chapter]) => (chapter === 'printer') === (group === 'printer'))
  .map(([name]) => name);
// These three outcomes differ between the two observed SBCL releases.
if (group === 'other') names.push('SYMBOL-FUNCTION.ERROR.5', 'NSTRING-UPCASE.11', 'NSTRING-DOWNCASE.11');
assert.equal(names.length, new Set(names).size);
const records = [];
for (const name of names) {
  const record = measure(cache, history, 'fresh', [name]);
  console.log('FIRST', name, record.rows[0][4]);
  records.push(record);
}
publish(records);
