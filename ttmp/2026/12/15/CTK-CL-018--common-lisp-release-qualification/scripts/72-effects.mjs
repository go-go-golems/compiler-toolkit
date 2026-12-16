// Hold registration fixed. The only change to the executed sequence is
// the original case that creates sandbox/scratch/foo.txt.
import assert from 'node:assert/strict';
import { measure, publish } from './71-measure.mjs';

const [cache, history] = process.argv.slice(2);
const prerequisite = 'ENSURE-DIRECTORIES-EXIST.8';
const consumers = ['INPUT-STREAM-P.4', 'OUTPUT-STREAM-P.4', 'OPEN-STREAM-P.3', 'OPEN-STREAM-P.5'];
const records = [];
// Repeat the pair in reverse order. Each measurement uses a new archive
// and a new process, so no prior invocation can supply the missing file.
for (const prepare of [false, true, true, false]) {
  const sequence = prepare ? [prerequisite, ...consumers] : consumers;
  const record = measure(cache, history, 'fresh', sequence);
  console.log('EFFECT', prepare, record.scratchFile, record.rows.map(row => row[4]));
  assert.equal(record.scratchFile, prepare);
  records.push(record);
}
publish(records);
